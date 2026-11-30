import { bangkokToday, OPEN_STATUSES, type Appointment } from "./appointment-rules";
import { repeatDate, repeatDays } from "./appointment-repeat";
import { supabaseAdmin } from "./supabase/admin";
import { logAppointmentEvent } from "./appointment-store";

export interface RepeatSuggestion { appointment: Appointment; days: number; date: string }

type Slim = { id: string; hn: string | null; purpose_id: string | null; purpose_text: string | null; appoint_date: string; status: string };
const samePurpose = (a: Slim | Appointment, b: Slim | Appointment) =>
  a.purpose_id ? a.purpose_id === b.purpose_id : (a.purpose_text ?? "").trim() === (b.purpose_text ?? "").trim();
const bookedOn = (a: Appointment) => (a.created_at ? bangkokToday(Date.parse(a.created_at)) : null);

/**
 * popup: คนไข้ที่มาตามนัดวันนี้ (ระบบขีดว่ามาแล้ว) มี HN ไม่ใช่นัดวัคซีนชุด ยังไม่มีใครจัดการ
 * ระยะนัดเดิม ≥ 7 วัน และยังไม่มีนัดเรื่องเดียวกันรออยู่ล่วงหน้า
 */
export async function repeatCandidates(now = Date.now()): Promise<RepeatSuggestion[]> {
  const db = supabaseAdmin();
  const today = bangkokToday(now);
  const { data } = await db.from("appointments").select("*")
    .eq("appoint_date", today).eq("status", "attended").is("repeat_prompted_at", null).is("series_id", null)
    .not("hn", "is", null).order("arrived_time", { ascending: true, nullsFirst: false }).limit(30);
  const rows = ((data ?? []) as Appointment[])
    .map((a) => ({ a, days: repeatDays(bookedOn(a), a.appoint_date) }))
    .filter((x): x is { a: Appointment; days: number } => !!x.a.hn?.trim() && x.days != null);
  if (!rows.length) return [];
  const { data: future } = await db.from("appointments").select("id, hn, purpose_id, purpose_text, appoint_date, status")
    .in("hn", [...new Set(rows.map((x) => x.a.hn as string))]).gt("appoint_date", today).in("status", OPEN_STATUSES);
  const ahead = (future ?? []) as Slim[];
  return rows
    .filter(({ a }) => !ahead.some((o) => o.hn === a.hn && samePurpose(o, a)))
    .map(({ a, days }) => ({ appointment: a, days, date: repeatDate(a.appoint_date, days) }));
}

/** ปุ่มนัดซ้ำในรายละเอียดนัด: เฉพาะนัดที่มาแล้ว ใช้ได้ทุกระยะ */
export async function repeatSuggestionFor(id: string): Promise<RepeatSuggestion | null> {
  const { data } = await supabaseAdmin().from("appointments").select("*").eq("id", id).maybeSingle();
  const a = data as Appointment | null;
  if (!a || a.status !== "attended") return null;
  const days = repeatDays(bookedOn(a), a.appoint_date, 1);
  return days ? { appointment: a, days, date: repeatDate(a.appoint_date, days) } : null;
}

/** จัดการแล้ว (ยืนยันนัดใหม่ หรือไม่ต้องนัด) — popup หายทุกเครื่อง */
export async function markRepeatHandled(id: string, staffId: string, outcome: "booked" | "none") {
  await supabaseAdmin().from("appointments").update({ repeat_prompted_at: new Date().toISOString() }).eq("id", id);
  await logAppointmentEvent(id, "repeat_handled", "staff", { staffId, detail: { outcome } });
}
