import { addDays, bangkokToday } from "./appointment-rules";
import { isCompleteCourse } from "./health-book-staff-rules";
import { hnVariants, normalizeHn } from "./patient-link-store";
import { REFILL_AFTER, REFILL_BEFORE, refillOf, type RefillMed } from "./refill-rules";
import { supabaseAdmin } from "./supabase/admin";

/** รายชื่อคนไข้ที่ยาประจำใกล้หมด/เพิ่งหมด (แท็บ "ยาใกล้หมด" ของเจ้าหน้าที่) */
export interface RefillRow { hn: string; endDate: string; daysLeft: number; drugs: string[]; /** นัดถัดไปที่ลงไว้ */ appt: string | null; contactedAt: string | null }
const db = () => supabaseAdmin();

async function pages<T>(ids: string[] | null, q: (part: string[], a: number, b: number) => PromiseLike<{ data: unknown }>): Promise<T[]> {
  const parts = ids ? Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => ids.slice(i * 200, i * 200 + 200)) : [[]];
  const out: T[] = [];
  for (const part of parts) for (let from = 0; ; from += 1000) {
    const { data } = await q(part, from, from + 999);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

export async function refillRows(course: string[], now = Date.now()): Promise<RefillRow[]> {
  const today = bangkokToday(now);
  const COLS = "subject, name, start_date, end_date, source, active, prn";
  type M = RefillMed & { subject: string };
  // อ่านเฉพาะคนที่มียาหมดในช่วงนี้ก่อน แล้วค่อยอ่านยาทั้งหมดของคนกลุ่มนั้น (ดูว่าได้ยารอบใหม่แล้วหรือยัง)
  const near = await pages<M>(null, (_p, a, b) => db().from("hb_meds").select(COLS).eq("active", true).eq("source", "clinic").gte("end_date", addDays(today, -REFILL_AFTER)).lte("end_date", addDays(today, REFILL_BEFORE)).order("id").range(a, b));
  const subjects = [...new Set(near.map((m) => m.subject).filter((s) => s.startsWith("hn:")))];
  if (!subjects.length) return [];
  const all = await pages<M>(subjects, (part, a, b) => db().from("hb_meds").select(COLS).in("subject", part).eq("active", true).order("id").range(a, b));
  const by = new Map<string, M[]>();
  for (const m of all) (by.get(m.subject) ?? by.set(m.subject, []).get(m.subject)!).push(m);
  const rows = [...by].flatMap(([subject, ms]) => { const x = refillOf(ms, today, (n) => isCompleteCourse(n, course)); return x ? [{ subject, hn: subject.slice(3), ...x }] : []; });
  if (!rows.length) return [];
  const [appts, marks] = await Promise.all([
    pages<{ hn: string; appoint_date: string }>([...new Set(rows.flatMap((r) => hnVariants(r.hn)))], (part, a, b) => db().from("appointments").select("hn, appoint_date").in("hn", part).in("status", ["scheduled", "confirmed", "reschedule_requested"]).gte("appoint_date", today).order("appoint_date").range(a, b)),
    pages<{ subject: string; end_date: string; created_at: string }>(rows.map((r) => r.subject), (part, a, b) => db().from("hb_refill_contacts").select("subject, end_date, created_at").in("subject", part).order("created_at").range(a, b)),
  ]);
  const nextAppt = new Map<string, string>();
  for (const a of appts) { const hn = normalizeHn(a.hn); if (hn && !(nextAppt.get(hn)! <= a.appoint_date)) nextAppt.set(hn, a.appoint_date); }
  const mark = new Map(marks.map((m) => [`${m.subject}|${m.end_date}`, m.created_at]));
  return rows.map((r) => ({ hn: r.hn, endDate: r.endDate, daysLeft: r.daysLeft, drugs: r.names, appt: nextAppt.get(r.hn) ?? null, contactedAt: mark.get(`${r.subject}|${r.endDate}`) ?? null }));
}
/** ยังต้องติดต่อ: ไม่มีนัดและยังไม่ได้กดว่าติดต่อแล้ว */
export const refillPending = (r: Pick<RefillRow, "appt" | "contactedAt">) => !r.appt && !r.contactedAt;

export async function markRefill(hn: string, endDate: string, staffId: string, on: boolean) {
  const subject = `hn:${hn}`;
  const { error } = on
    ? await db().from("hb_refill_contacts").upsert({ subject, end_date: endDate, staff_id: staffId, created_at: new Date().toISOString() }, { onConflict: "subject,end_date" })
    : await db().from("hb_refill_contacts").delete().eq("subject", subject).eq("end_date", endDate);
  if (error) throw new Error("บันทึกไม่สำเร็จ");
}
