import { dropTelemedDuplicates } from "./telemed-dupes";
import { rxQuietToday, withRxUsage } from "./rx-capture";
import { autoDays, nextDoseNo, reviewRank, rxPlan, vaxGivenOn, vaxVisitState, type VaxDose } from "./health-book-staff-rules";
import { supabaseAdmin } from "./supabase/admin";
import { ehpDiff, ehpPending, type HisBase, type HisLine, type MedChange } from "./visit-med-edit-rules";
import { hnVariants, normalizeHn } from "./patient-link-store";
import { bangkokClock, bangkokToday } from "./appointment-rules";
import { bodyOf, thresholds } from "./health-book-store";
import { ekgOfHns } from "./ekg-store";
import { abnormalValues } from "./lab-values-store";
import { visitHistoryOfHn, type VisitHistory } from "./visit-history";
import { LABEL_CLINIC_KEY, labelClinic as loadLabelClinic } from "./drug-label-store";
import { vaccineGroupOf, hisVaccineRows, joinClinicRows, mergeVaccines, numberDoses, seriesRows, vaccineSeriesOf, type VaccineSeries } from "./vaccine-series";
import {
  bpLevel, cleanHisText, isDate, parseHeight, isTime, levelLabel, mergeThresholds, normalizeDrugName, shortHn, subjectOfHn, sugarLevel,
  type MedLite, type Thresholds, type VitalLevel,
} from "./health-book-rules";
import {
  addDays, adherence, checkPlan, clampHbPageSize, endDateOf, HB_PAGE_SIZE, HB_SORT_DEFAULT_DIR, parseHbSort, normalizePlan, COMPLETE_COURSE_NOTE, DEFAULT_COMPLETE_COURSE, HB_WAIT_DAYS, isCompleteCourse, isVaccineLine, normalizeCourseList, normalizeVaccineCodes, PENDING_DAYS, usageText, vaccineNameFor, normalizeStaleDays, visitSkip, type VisitSkip,
  type Adherence, type HbSort, type HbStaffTab, type Meal, type Plan, type VaccineCode, type VaxReview, type VisitReview,
} from "./health-book-staff-rules";

/**
 * สมุดสุขภาพ ฝั่งเจ้าหน้าที่ DocDesk
 * - หน้ารายการ: visit ของคนไข้ที่ผูก LINE ที่รอบันทึกยา · วัคซีน · คนที่บันทึกเอง · คนไข้ทั้งหมด
 * - หน้าสมุดของคนไข้ (ตาม HN): บันทึกยาจาก visit (เจ้าหน้าที่เลือกเอง ไม่เลือกไว้ล่วงหน้า) · ยาในสมุด · ค่าสุขภาพ · วัคซีน · ผลแล็บที่ส่งแล้ว
 * - กล่องในแผงข้อมูลลูกค้า: สรุปที่ต้องใช้ระหว่างแชท
 * บันทึกยาไม่ส่งข้อความ LINE (ไม่ใช้โควตา) · คนไข้เห็นในสมุดทันทีที่เปิด
 */
import { REMINDER_KEY, remindersEnabled, reminderStats } from "./med-reminders";
import { refillPending, refillRows, type RefillRow } from "./refill-store";
export class HbStaffError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

const db = () => supabaseAdmin();
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,64}$/.test(v);

// ---------------------------------------------------------------------------
// ตั้งค่า
// ---------------------------------------------------------------------------
export async function vaccineCodes(): Promise<VaccineCode[]> {
  const { data } = await db().from("settings").select("value").eq("key", "health_book_vaccine_codes").maybeSingle();
  return normalizeVaccineCodes((data as { value?: unknown } | null)?.value);
}
export async function completeCourse(): Promise<string[]> {
  const { data } = await db().from("settings").select("value").eq("key", "health_book_complete_course").maybeSingle();
  const v = (data as { value?: unknown } | null)?.value;
  return Array.isArray(v) ? normalizeCourseList(v) : DEFAULT_COMPLETE_COURSE;
}
/** visit เก่ากว่ากี่วันไม่ต้องบันทึกยา (ยาที่คำนวณวันหมดไม่ได้) · ตั้งค่า > สมุดสุขภาพ */
export async function staleDays(): Promise<number> {
  const { data } = await db().from("settings").select("value").eq("key", "health_book_stale_days").maybeSingle();
  return normalizeStaleDays((data as { value?: unknown } | null)?.value);
}
/** วิธีใช้ตั้งต้นของยา (preset) · คนที่ไม่เคยได้ยานี้ใช้ค่านี้ */
export async function presetsOf(icodes: string[]): Promise<Record<string, Plan>> {
  const out: Record<string, Plan> = {};
  const ids = [...new Set(icodes)];
  if (!ids.length) return out;
  const { data } = await db().from("hb_drug_presets").select("icode, plan").in("icode", ids);
  for (const r of (data ?? []) as { icode: string; plan: unknown }[]) { const pl = normalizePlan(r.plan); if (pl) out[r.icode] = pl; }
  return out;
}
export interface PersonPlan extends Plan { on: string }
/** วิธีใช้ที่แต่ละคนได้ครั้งล่าสุด (ยาจากคลินิก ย้อนหลัง 1 ปี) · ใช้ก่อน preset เพราะคนเดิมมักได้ยาเดิมวิธีเดิม */
export async function personPlansOf(subjects: string[], icodes: string[], today: string): Promise<Map<string, Record<string, PersonPlan>>> {
  const out = new Map<string, Record<string, PersonPlan>>();
  const subs = [...new Set(subjects)], ids = [...new Set(icodes)];
  if (!subs.length || !ids.length) return out;
  const { data } = await db().from("hb_meds").select("subject, icode, dose, method, meal, times, prn, alt_day, note, start_date")
    .in("subject", subs).in("icode", ids).eq("source", "clinic").gte("start_date", addDays(today, -365))
    .order("start_date", { ascending: false }).order("created_at", { ascending: false }).limit(2000);
  for (const m of (data ?? []) as { subject: string; icode: string; dose: string | null; method: string | null; meal: Meal; times: string[] | null; prn: boolean; alt_day: boolean; note: string | null; start_date: string }[]) {
    const rec = out.get(m.subject) ?? out.set(m.subject, {}).get(m.subject)!;
    if (rec[m.icode]) continue;
    rec[m.icode] = { dose: m.dose ?? "", method: m.method ?? "รับประทาน", meal: m.meal, times: m.times ?? [], prn: m.prn, altDay: m.alt_day, note: m.note ?? "", on: m.start_date };
  }
  return out;
}
const withPerson = (presets: Record<string, Plan>, mine: Record<string, PersonPlan> | undefined): Record<string, Plan> => ({ ...presets, ...(mine ?? {}) });

export async function hbSettings() {
  const [t, codes, course, labelClinic, stale, remindersOn, reminderInfo] = await Promise.all([thresholds(), vaccineCodes(), completeCourse(), loadLabelClinic(), staleDays(), remindersEnabled(), reminderStats().catch(() => null)]);
  return { thresholds: t, vaccineCodes: codes, completeCourse: course, labelClinic, staleDays: stale, remindersOn, reminderInfo };
}
/** ปิดคำขอของคนไข้โดยไม่ต้องแก้ยา (เช่น โทรคุยแล้ว) */
export async function closeAsk(staffId: string, rawHn: unknown, id: unknown) {
  const hn = hnOrThrow(rawHn);
  if (!isId(id)) throw new HbStaffError("ไม่พบคำขอนี้", 404);
  const { data } = await db().from("hb_med_requests").select("id, subject").eq("id", id).maybeSingle();
  if (!data || (data as { subject: string }).subject !== subjectOfHn(hn)) throw new HbStaffError("ไม่พบคำขอนี้", 404);
  await db().from("hb_med_requests").update({ status: "dismissed", done_by: staffId, done_at: new Date().toISOString() }).eq("id", id);
}
export async function saveHbSettings(b: Record<string, unknown>) {
  const rows: { key: string; value: unknown; updated_at?: string }[] = [];
  if (b.thresholds !== undefined) {
    const t = mergeThresholds(b.thresholds);
    const bad = checkThresholds(t);
    if (bad) throw new HbStaffError(bad);
    rows.push({ key: "health_book_thresholds", value: t });
  }
  if (b.vaccineCodes !== undefined) rows.push({ key: "health_book_vaccine_codes", value: normalizeVaccineCodes(b.vaccineCodes) });
  if (b.completeCourse !== undefined) rows.push({ key: "health_book_complete_course", value: normalizeCourseList(b.completeCourse) });
  if (typeof b.remindersOn === "boolean") rows.push({ key: REMINDER_KEY, value: { enabled: b.remindersOn } });
  if (b.staleDays !== undefined) {
    const n = Math.round(Number(b.staleDays));
    if (!Number.isFinite(n) || n < 1 || n > 365) throw new HbStaffError("จำนวนวันต้องอยู่ระหว่าง 1–365");
    rows.push({ key: "health_book_stale_days", value: n });
  }
  if (b.labelClinic !== undefined) {
    const o = (b.labelClinic && typeof b.labelClinic === "object" ? b.labelClinic : {}) as Record<string, unknown>;
    const s = (x: unknown) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "");
    const th = s(o.th), address = s(o.address), addressEn = s(o.addressEn);
    if (!th || th.length > 60) throw new HbStaffError("ชื่อคลินิกบนฉลากยาต้องมี 1–60 ตัวอักษร");
    if (!address || address.length > 70) throw new HbStaffError("ที่อยู่บนฉลากยาต้องมี 1–70 ตัวอักษร");
    if (addressEn.length > 70) throw new HbStaffError("ที่อยู่ภาษาอังกฤษบนฉลากยาต้องไม่เกิน 70 ตัวอักษร");
    rows.push({ key: LABEL_CLINIC_KEY, value: { th, address, addressEn } });
  }
  if (!rows.length) throw new HbStaffError("ไม่มีค่าที่แก้ได้");
  const { error } = await db().from("settings").upsert(rows, { onConflict: "key" });
  if (error) throw new HbStaffError("บันทึกไม่สำเร็จ", 500);
  return hbSettings();
}
function checkThresholds(t: Thresholds): string | null {
  const { bpHome: h, bpClinic: c, sugar: s } = t;
  const all = [h.highSys, h.highDia, h.veryHighSys, h.veryHighDia, h.lowSys, h.lowDia, c.highSys, c.highDia, s.low, s.beforeMax, s.afterMax, s.veryHigh];
  if (all.some((n) => !Number.isFinite(n) || n <= 0 || n > 600)) return "เกณฑ์ต้องเป็นตัวเลข 1–600";
  if (h.veryHighSys <= h.highSys || h.veryHighDia <= h.highDia) return "เกณฑ์ความดันสูงมาก ต้องมากกว่าเกณฑ์สูง";
  if (h.lowSys >= Math.min(h.highSys, c.highSys) || h.lowDia >= Math.min(h.highDia, c.highDia)) return "เกณฑ์ความดันต่ำ ต้องน้อยกว่าเกณฑ์สูง";
  if (!(s.low < s.beforeMax && s.beforeMax <= s.afterMax && s.afterMax < s.veryHigh)) return "เกณฑ์น้ำตาลต้องเรียง ต่ำ < ก่อนอาหาร ≤ หลังอาหาร < สูงมาก";
  return null;
}

// ---------------------------------------------------------------------------
// HN ที่ผูกกับแชท LINE (คนไข้เปิดสมุดได้)
// ---------------------------------------------------------------------------
interface LineLink { hn: string; conversationId: string; role: "patient" | "relative"; patientName: string | null; linkedAt: string }
async function lineLinks(hns?: string[]): Promise<LineLink[]> {
  let q = db().from("patient_links").select("hn, conversation_id, role, patient_name, linked_at");
  if (hns) {
    const vars = [...new Set(hns.flatMap(hnVariants))];
    if (!vars.length) return [];
    q = q.in("hn", vars);
  }
  const { data } = await q;
  const links = (data ?? []) as { hn: string; conversation_id: string; role: string | null; patient_name: string | null; linked_at: string }[];
  if (!links.length) return [];
  const { data: convs } = await db().from("conversations").select("id, channel_id").in("id", [...new Set(links.map((l) => l.conversation_id))]);
  const chIds = [...new Set(((convs ?? []) as { channel_id: string }[]).map((c) => c.channel_id))];
  const { data: chs } = chIds.length ? await db().from("channels").select("id, type").in("id", chIds) : { data: [] };
  const line = new Set(((chs ?? []) as { id: string; type: string }[]).filter((c) => c.type === "line").map((c) => c.id));
  const lineConv = new Set(((convs ?? []) as { id: string; channel_id: string }[]).filter((c) => line.has(c.channel_id)).map((c) => c.id));
  return links.filter((l) => lineConv.has(l.conversation_id)).flatMap((l) => {
    const hn = normalizeHn(l.hn);
    return hn ? [{ hn, conversationId: l.conversation_id, role: (l.role === "relative" ? "relative" : "patient") as LineLink["role"], patientName: l.patient_name, linkedAt: l.linked_at }] : [];
  });
}

export async function patientNames(hns: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!hns.length) return out;
  const vars = [...new Set(hns.flatMap(hnVariants))];
  const [{ data: cache }, { data: pts }] = await Promise.all([
    db().from("his_patient_cache").select("hn, full_name").in("hn", vars),
    db().from("patients").select("hn, full_name").in("hn", vars),
  ]);
  for (const r of [...((pts ?? []) as { hn: string; full_name: string | null }[]), ...((cache ?? []) as { hn: string; full_name: string | null }[])]) {
    const hn = normalizeHn(r.hn);
    if (hn && r.full_name?.trim()) out.set(hn, r.full_name.trim());
  }
  // ยังไม่มีในแคช: ชื่อตอนผูก LINE หรือชื่อใน visit
  const missing = hns.filter((h) => !out.has(normalizeHn(h) ?? ""));
  if (missing.length) {
    const mv = [...new Set(missing.flatMap(hnVariants))];
    const [{ data: links }, { data: visits }] = await Promise.all([
      db().from("patient_links").select("hn, patient_name").in("hn", mv),
      db().from("his_visit_cache").select("hn, patient_name, visit_date").in("hn", mv).order("visit_date", { ascending: false }),
    ]);
    for (const r of [...((links ?? []) as { hn: string; patient_name: string | null }[]), ...((visits ?? []) as { hn: string; patient_name: string | null }[])]) {
      const hn = normalizeHn(r.hn);
      if (hn && !out.has(hn) && r.patient_name?.trim()) out.set(hn, r.patient_name.trim());
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// visit + ยาจาก iService
// ---------------------------------------------------------------------------
interface VisitDbRow { vn: string; hn: string; patient_name?: string | null; visit_date: string; visit_time: string | null; doctor_name: string | null; diagnosis?: string | null; rights?: string | null; age_y?: number | null; bps?: number | null; bpd?: number | null; temp?: number | null; bw?: number | null; bmi?: number | null }
export interface VisitDrugLine { icode: string; name: string; qty: number | null; unit: string | null; usage: string | null; vaccine: boolean; recorded: boolean; vaxName?: string; asked?: boolean; course?: boolean; rx?: boolean }

/** ดึงทุกแถว: แบ่งรายการ id เป็นชุด (URL ไม่ยาวเกิน) และอ่านทีละ 1000 แถว (เพดานของฐานข้อมูล) */
async function allRows<T>(ids: string[], q: (part: string[], from: number, to: number) => PromiseLike<{ data: unknown }>): Promise<T[]> {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += 150) parts.push(ids.slice(i, i + 150));
  // ขอทุกชุดพร้อมกัน ผลเรียงตามชุดเดิม
  const got = await Promise.all(parts.map(async (part) => {
    const out: T[] = [];
    for (let a = 0; ; a += 1000) {
      const { data } = await q(part, a, a + 999);
      const rows = (data ?? []) as T[];
      out.push(...rows);
      if (rows.length < 1000) break;
    }
    return out;
  }));
  return got.flat();
}

/** visit ของ HN ที่ผูกแชท LINE ในช่วงวัน (เริ่มจาก HN ที่ผูก ไม่ดึง visit ทั้งคลินิก) */
/** visit ของทุกคนในช่วงวัน (ไม่ต้องผูก LINE เพราะพิมพ์ฉลากยาจากที่นี่) · line = HN นี้ผูก LINE แล้ว ได้เตือนกินยา */
async function visitsBetween(from: string, to: string): Promise<(VisitDbRow & { line: boolean })[]> {
  const [links, rows] = await Promise.all([
    lineLinks(),
    allRows<VisitDbRow>([from], (_p, a, b) =>
      db().from("his_visit_cache").select("vn, hn, patient_name, visit_date, visit_time, doctor_name").gte("visit_date", from).lte("visit_date", to).order("vn").range(a, b)),
  ]);
  const linked = new Set(links.map((l) => l.hn));
  const seen = new Set<string>();
  return rows.flatMap((v) => { const hn = normalizeHn(v.hn); if (!hn || seen.has(v.vn)) return []; seen.add(v.vn); return [{ ...v, line: linked.has(hn) }]; });
}

export async function drugLines(vns: string[], codes: VaccineCode[], visits?: VisitDbRow[]): Promise<Map<string, VisitDrugLine[]>> {
  const out = new Map<string, VisitDrugLine[]>();
  if (!vns.length) return out;
  const data = await allRows<{ vn: string; icode: string; drug_name: string; qty: number | string | null; unit: string | null; usage_text: string | null }>(vns, (part, a, b) =>
    db().from("his_visit_drug_cache").select("vn, icode, drug_name, qty, unit, usage_text").in("vn", part).order("drug_name").order("vn").order("icode").range(a, b));
  // วิธีใช้ที่หมอสั่งใน EHP CiS (iService ไม่ส่งมา)
  for (const d of await withRxUsage(data, visits) as { vn: string; icode: string; drug_name: string; qty: number | string | null; unit: string | null; usage_text: string | null; from_rx?: boolean }[]) {
    const list = out.get(d.vn) ?? [];
    list.push({ icode: d.icode, name: normalizeDrugName(d.drug_name), qty: d.qty == null ? null : Number(d.qty), unit: cleanHisText(d.unit) || null, usage: d.usage_text, rx: !!d.from_rx, vaccine: isVaccineLine(d.icode, d.drug_name, codes), recorded: false, ...(isVaccineLine(d.icode, d.drug_name, codes) ? { vaxName: vaccineNameFor(d.icode, normalizeDrugName(d.drug_name), codes) } : {}) });
    out.set(d.vn, list);
  }
  return out;
}

/** visit + ยาของช่วงวัน อ่านครั้งเดียวใช้ทั้งรายการยาและรายการวัคซีน */
interface RangeData { visits: (VisitDbRow & { line: boolean })[]; lines: Map<string, VisitDrugLine[]> }
async function rangeData(from: string, to: string, codes: VaccineCode[]): Promise<RangeData> {
  const visits = await visitsBetween(from, to);
  return { visits, lines: await drugLines(visits.map((v) => v.vn), codes, visits) };
}

async function reviewsOf(vns: string[]): Promise<Map<string, VisitReview>> {
  const out = new Map<string, VisitReview>();
  if (!vns.length) return out;
  const [data, pdata, rdata] = await Promise.all([
    allRows<{ vn: string; status: "recorded" | "none"; med_count: number }>(vns, (part, a, b) => db().from("hb_visit_reviews").select("vn, status, med_count").in("vn", part).order("vn").range(a, b)),
    allRows<{ vn: string | null }>(vns, (part, a, b) => db().from("hb_label_prints").select("vn").in("vn", part).order("id").range(a, b)),
    // ยังไม่ได้รัน migration 101 = error → ไม่มีฉลากที่ต้องพิมพ์ใหม่ (หน้าไม่พัง)
    allRows<{ vn: string }>(vns, (part, a, b) => db().from("hb_meds").select("vn").eq("relabel", true).eq("active", true).in("vn", part).order("id").range(a, b)),
  ]);
  const relabel = new Map<string, number>();
  for (const m of rdata) relabel.set(m.vn, (relabel.get(m.vn) ?? 0) + 1);
  const prints = new Map<string, number>();
  for (const p of pdata) if (p.vn) prints.set(p.vn, (prints.get(p.vn) ?? 0) + 1);
  for (const r of data) out.set(r.vn, { status: r.status, count: r.med_count, printed: prints.get(r.vn) ?? 0, ...(relabel.get(r.vn) ? { relabel: relabel.get(r.vn) } : {}) });
  return out;
}

interface EditedRow { id: string; vn: string; icode: string | null; active: boolean; dose: string | null; method: string | null; meal: Meal; times: string[] | null; prn: boolean | null; alt_day: boolean | null; qty: number | string | null; his_base: HisBase | null }
export const hisLineOf = (l: VisitDrugLine): HisLine => ({ usage: l.usage, qty: l.qty, unit: l.unit });
/** ยาที่เจ้าหน้าที่แก้ไว้ แล้ว EHP เปลี่ยนเป็นค่าอื่นทีหลัง: VN → รหัสแถวยา → ค่าใน EHP ตอนนี้ · pending = VN ที่ EHP ยังไม่แก้ตาม */
export async function ehpDiffsOf(vns: string[], lines: Map<string, VisitDrugLine[]>, pending?: Set<string>) {
  const out = new Map<string, Map<string, NonNullable<ReturnType<typeof ehpDiff>>>>();
  if (!vns.length) return out;
  const rows = await allRows<EditedRow>(vns, (part, a, b) => db().from("hb_meds").select("id, vn, icode, active, dose, method, meal, times, prn, alt_day, qty, his_base").not("his_base", "is", null).in("vn", part).order("id").range(a, b));
  for (const m of rows) {
    const ls = lines.get(m.vn);
    // ยังไม่มีรายการยาจาก iService เลย = ข้อมูลยังไม่มา ไม่ใช่หมอลบ
    if (!ls?.length) continue;
    const l = ls.find((x) => x.icode === m.icode);
    const med = { ...m, qty: m.qty == null ? null : Number(m.qty) }, now = l ? hisLineOf(l) : null;
    if (ehpPending(med, m.his_base, now)) pending?.add(m.vn);
    const d = ehpDiff(med, m.his_base, now, !!m.his_base?.swapOf && !ls.some((x) => x.icode === m.his_base!.swapOf));
    if (d) (out.get(m.vn) ?? out.set(m.vn, new Map()).get(m.vn)!).set(m.id, d);
  }
  return out;
}
const withEhp = (r: VisitReview, n: number | undefined): VisitReview => (r && n ? { ...r, ehp: n } : r);

/** วัคซีนของ visit ที่ลงสมุดแล้ว: VN → รหัสยา */
async function vaxRecordedOf(vns: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!vns.length) return out;
  const rows = await allRows<{ vn: string | null; icode: string | null }>(vns, (part, a, b) => db().from("hb_vaccines").select("vn, icode").in("vn", part).order("id").range(a, b));
  for (const r of rows) if (r.vn && r.icode) (out.get(r.vn) ?? out.set(r.vn, new Set()).get(r.vn)!).add(r.icode);
  return out;
}
async function vaxReviewsOf(vns: string[]): Promise<Map<string, VaxReview>> {
  const out = new Map<string, VaxReview>();
  if (!vns.length) return out;
  const { data } = await db().from("hb_vaccine_reviews").select("vn, status, vax_count").in("vn", vns);
  for (const r of (data ?? []) as { vn: string; status: "recorded" | "none"; vax_count: number }[]) out.set(r.vn, { status: r.status, count: r.vax_count });
  return out;
}
const vaxLines = (lines: VisitDrugLine[] | undefined) => (lines ?? []).filter((l) => l.vaccine);

/** ยาที่บันทึกต้องเป็นยา (ไม่ใช่วัคซีน) อย่างน้อย 1 รายการ visit จึงนับเป็นงาน */
const medLines = (lines: VisitDrugLine[] | undefined) => (lines ?? []).filter((l) => !l.vaccine);

// ---------------------------------------------------------------------------
// หน้ารายการ
// ---------------------------------------------------------------------------
export interface WaitRow { vn: string; hn: string; name: string; date: string; time: string | null; doctor: string | null; line: boolean; drugs: string[]; review: VisitReview; asked: number; skip: VisitSkip }

/** คำขอจากคนไข้ที่ยังเปิดอยู่: VN → จำนวน (ขอใส่วิธีกินยาจาก visit + ขอแก้วิธีกินยาที่มาจาก visit นั้น) */
async function openAsks(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const { data } = await db().from("hb_med_requests").select("vn, med_id").eq("status", "open").limit(1000);
  const rows = (data ?? []) as { vn: string | null; med_id: string | null }[];
  const medIds = rows.filter((r) => !r.vn && r.med_id).map((r) => r.med_id!);
  const { data: meds } = medIds.length ? await db().from("hb_meds").select("id, vn").in("id", medIds) : { data: [] };
  const vnOfMed = new Map(((meds ?? []) as { id: string; vn: string | null }[]).map((m) => [m.id, m.vn]));
  for (const r of rows) { const vn = r.vn ?? (r.med_id ? vnOfMed.get(r.med_id) : null); if (vn) out.set(vn, (out.get(vn) ?? 0) + 1); }
  return out;
}

/** visit ที่มียา (HN ผูก LINE) ในช่วงวัน + visit ที่คนไข้ขอ (นอกช่วงก็ขึ้น) · ยังไม่บันทึก/มีคำขอ ขึ้นก่อน */
async function visitsOnDay(day: string, codes: VaccineCode[], to = day, withAsks = false, today = bangkokToday(), base?: Promise<RangeData>): Promise<WaitRow[]> {
  const [asks, range] = await Promise.all([withAsks ? openAsks() : new Map<string, number>(), base ?? rangeData(day, to, codes)]);
  const mine = [...range.visits];
  let lines = range.lines;
  const have = new Set(mine.map((v) => v.vn));
  const extra = [...asks.keys()].filter((vn) => !have.has(vn));
  if (extra.length) {
    const { data } = await db().from("his_visit_cache").select("vn, hn, patient_name, visit_date, visit_time, doctor_name").in("vn", extra);
    const more = (data ?? []) as VisitDbRow[];
    mine.push(...more.map((v) => ({ ...v, line: true })));
    lines = new Map([...lines, ...await drugLines(more.map((v) => v.vn), codes, more)]);
  }
  if (!mine.length) return [];
  const [firstReviews, stale] = await Promise.all([reviewsOf(mine.map((v) => v.vn)), staleDays()]);
  // ได้วิธีใช้จากหมอแล้ว แต่ยังไม่ได้ลงสมุด: ลงให้เองเลย (หน้ารายการรีเฟรชทุก 30 วินาที)
  // เฉพาะ visit ในช่วงที่ลงให้เอง และมียาที่ยังไม่ได้ลงจริง (ปกติลงตั้งแต่ตอนส่วนขยายส่งมาแล้ว) ไม่ทำซ้ำทุกรอบรีเฟรช
  const rxVisits = mine.filter((v) => v.visit_date >= addDays(today, -(AUTO_DAYS - 1)) && firstReviews.get(v.vn)?.status !== "none" && medLines(lines.get(v.vn)).some((l) => l.rx));
  const inBook = new Set<string>(), active = new Set<string>();
  if (rxVisits.length) {
    const { data } = await db().from("hb_meds").select("vn, icode, active").in("vn", rxVisits.map((v) => v.vn)).eq("source", "clinic");
    for (const m of (data ?? []) as { vn: string; icode: string | null; active: boolean }[]) { inBook.add(`${m.vn}|${m.icode}`); if (m.active) active.add(`${m.vn}|${m.icode}`); }
  }
  // พิมพ์ฉลากไปแล้วแต่ EHP เปลี่ยนจำนวน (ยังไม่ได้รัน migration 101 = ข้ามไป)
  const printedVns = rxVisits.filter((v) => firstReviews.get(v.vn)?.printed).map((v) => v.vn);
  const qtyChanged = new Set<string>();
  if (printedVns.length) {
    const { data } = await db().from("hb_meds").select("vn, icode, label_qty").in("vn", printedVns).eq("active", true).eq("relabel", false).is("qty", null).not("label_qty", "is", null);
    for (const m of (data ?? []) as { vn: string; icode: string | null; label_qty: number | string }[]) {
      const q = lines.get(m.vn)?.find((l) => l.icode === m.icode)?.qty;
      if (q != null && q !== Number(m.label_qty)) qtyChanged.add(m.vn);
    }
  }
  const rxHns = [...new Set(rxVisits.filter((v) => {
    const ls = medLines(lines.get(v.vn)), key = (l: VisitDrugLine) => `${v.vn}|${l.icode}`;
    return qtyChanged.has(v.vn) || ls.some((l) => l.rx && !inBook.has(key(l))) || (!firstReviews.get(v.vn) && ls.every((l) => active.has(key(l))));
  }).map((v) => normalizeHn(v.hn)!))];
  const changed = rxHns.length ? (await Promise.all(rxHns.map((hn) => autoRecordVisits(hn).catch(() => 0)))).some((n) => n > 0) : false;
  const [reviews, ehp] = await Promise.all([changed ? reviewsOf(mine.map((v) => v.vn)) : firstReviews, ehpDiffsOf(mine.map((v) => v.vn), lines)]);
  // ยาหมดแล้ว/เก่าเกิน: คำนวณเฉพาะ visit ที่ยังไม่บันทึก
  const open = mine.filter((v) => !reviews.get(v.vn));
  const openIcodes = open.flatMap((v) => medLines(lines.get(v.vn)).map((l) => l.icode));
  const [presets, plansBy] = await Promise.all([presetsOf(openIcodes), personPlansOf(open.map((v) => subjectOfHn(normalizeHn(v.hn)!)), openIcodes, today)]);
  return mine.flatMap((v) => {
    const meds = medLines(lines.get(v.vn));
    if (!meds.length) return [];
    const review = withEhp(reviews.get(v.vn) ?? null, ehp.get(v.vn)?.size);
    return [{ vn: v.vn, hn: normalizeHn(v.hn)!, name: v.patient_name?.trim() || `HN ${shortHn(v.hn)}`, date: v.visit_date, time: v.visit_time, doctor: v.doctor_name, line: v.line, drugs: meds.map((l) => l.name), review, asked: asks.get(v.vn) ?? 0, skip: review || asks.get(v.vn) ? null : visitSkip(v.visit_date, meds, withPerson(presets, plansBy.get(subjectOfHn(normalizeHn(v.hn)!))), today, stale) }];
  }).sort((a, b) => b.asked - a.asked || (a.skip && !a.review ? 2 : reviewRank(a.review)) - (b.skip && !b.review ? 2 : reviewRank(b.review)) || (a.time ?? "").localeCompare(b.time ?? ""));
}
const medPending = (r: WaitRow) => (!r.review && !r.skip) || !!r.review?.ehp || r.asked > 0;

export interface VaxWaitRow { vn: string; hn: string; name: string; date: string; time: string | null; doctor: string | null; line: boolean; vaccines: string[]; review: VaxReview }
/** visit ของวันนั้นที่มีวัคซีนในใบสั่งยา (ทุกคน เหมือนหน้ายา) · ยังไม่บันทึกขึ้นก่อน */
async function vaxVisitsOnDay(day: string, codes: VaccineCode[], to = day, base?: Promise<RangeData>): Promise<VaxWaitRow[]> {
  const range = await (base ?? rangeData(day, to, codes));
  const rows = await vaxRows(range);
  // วัคซีนที่จ่ายใน iService แล้วยังไม่ลงสมุด: ลงให้เองพร้อมเลขเข็ม (ปกติเหลือเฉพาะ visit ใหม่)
  const since = addDays(bangkokToday(), -(HB_WAIT_DAYS - 1));
  const hns = [...new Set(rows.filter((r) => !r.review && r.date >= since).map((r) => r.hn))].slice(0, 30);
  if (!hns.length) return rows;
  let added = 0;
  for (let i = 0; i < hns.length; i += 5) added += (await Promise.all(hns.slice(i, i + 5).map((hn) => autoRecordVaccines(hn).catch((e) => { console.error("auto vaccine failed", e instanceof Error ? e.message : e); return 0; })))).reduce((a, b) => a + b, 0);
  return added ? vaxRows(range) : rows;
}
async function vaxRows({ visits: mine, lines }: RangeData): Promise<VaxWaitRow[]> {
  if (!mine.length) return [];
  // มีนัดชุดวัคซีนที่บันทึกว่าฉีดแล้ววันนั้น = บันทึกแล้วจากระบบนัด ไม่ต้องบันทึกซ้ำ · visit ที่มีหลายวัคซีนดูทีละตัว
  const withVax = mine.filter((v) => vaxLines(lines.get(v.vn)).length);
  const vns = withVax.map((v) => v.vn);
  const [reviews, recorded, series] = await Promise.all([
    vaxReviewsOf(vns), vaxRecordedOf(vns),
    vaccineSeriesOf([...new Set(withVax.map((v) => normalizeHn(v.hn)!))]).catch(() => new Map<string, VaccineSeries[]>()),
  ]);
  const given = new Map([...series].map(([hn, list]) => [hn, vaxGivenOn(seriesRows(list))]));
  return mine.flatMap((v) => {
    const vx = vaxLines(lines.get(v.vn));
    if (!vx.length) return [];
    const hn = normalizeHn(v.hn)!;
    const { review } = vaxVisitState(vx, reviews.get(v.vn) ?? null, recorded.get(v.vn) ?? new Set(), given.get(hn.replace(/^0+/, ""))?.get(v.visit_date));
    return [{ vn: v.vn, hn, name: v.patient_name?.trim() || `HN ${shortHn(v.hn)}`, date: v.visit_date, time: v.visit_time, doctor: v.doctor_name, line: v.line, vaccines: vx.map((l) => l.name), review }];
  }).sort((a, b) => Number(!!a.review) - Number(!!b.review) || (a.time ?? "").localeCompare(b.time ?? ""));
}

const matchQ = (q: string, ...vals: (string | null | undefined)[]) => {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  const bare = t.replace(/^0+/, "");
  return vals.some((v) => { const s = (v ?? "").toLowerCase(); return s.includes(t) || (!!bare && /^\d+$/.test(t) && s.replace(/^0+/, "") === bare); });
};
const pageOfSize = <T,>(rows: T[], page: number, size = HB_PAGE_SIZE) => {
  const last = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), last);
  return { rows: rows.slice((p - 1) * size, p * size), total: rows.length, page: p, pageSize: size };
};

export interface HbSummary { waitMeds: number; waitVax: number; users: number; refill: number; rxQuiet: boolean }
/** การ์ดบนหน้า: งานที่ยังรอบันทึกในช่วง HB_WAIT_DAYS วัน · คนที่ใช้สมุด */
async function summary(today: string, codes: VaccineCode[], medRows?: WaitRow[], vaxRows?: VaxWaitRow[], refill?: RefillRow[]): Promise<HbSummary> {
  const from = addDays(today, -(HB_WAIT_DAYS - 1));
  const base = medRows && vaxRows ? undefined : rangeData(from, today, codes);
  const [rows, vax, users, rxQuiet, refills] = await Promise.all([
    medRows ? Promise.resolve(medRows) : visitsOnDay(from, codes, today, true, today, base),
    vaxRows ? Promise.resolve(vaxRows) : vaxVisitsOnDay(from, codes, today, base),
    bookUserIds(),
    rxQuietToday(),
    refill ?? completeCourse().then((c) => refillRows(c)).catch((): RefillRow[] => []),
  ]);
  // เตือนเฉพาะวันที่มีคนไข้ได้ยาแล้ว (เช้าก่อนมีคนไข้ไม่เตือน)
  const hadDrugsToday = rows.some((r) => r.date === today && r.drugs.length > 0);
  return { waitMeds: rows.filter(medPending).length, waitVax: vax.filter((r) => !r.review).length, users: users.size, refill: refills.filter(refillPending).length, rxQuiet: rxQuiet && hadDrugsToday };
}

/** badge ที่เมนู: visit วันนี้ที่รอบันทึกยา */
/** เวลาที่ดึงยาของวันนี้จาก iService ล่าสุด (ISO) */
export async function hisFetchedAt(today = bangkokToday()): Promise<string | null> {
  const { data } = await db().from("his_visit_drug_cache").select("fetched_at").eq("visit_date", today).order("fetched_at", { ascending: false }).limit(1);
  return ((data ?? []) as { fetched_at: string | null }[])[0]?.fetched_at ?? null;
}

/** ดึง visit + ยาของวันนี้จาก iService ทันที (ไม่ต้องรอรอบ 5 นาที) · ดึงไปไม่ถึง 20 วินาทีที่แล้วไม่ดึงซ้ำ */
let refreshing: Promise<{ fetchedAt: string | null; skipped?: boolean }> | null = null;
export function refreshTodayFromHis(now = Date.now()): Promise<{ fetchedAt: string | null; skipped?: boolean }> {
  // หลายเครื่องกดพร้อมกัน: รอผลรอบเดียวกัน ไม่ดึงซ้อน
  refreshing ??= pullToday(now).finally(() => { refreshing = null; });
  return refreshing;
}
async function pullToday(now: number): Promise<{ fetchedAt: string | null; skipped?: boolean }> {
  const today = bangkokToday(now);
  const last = await hisFetchedAt(today);
  if (last && now - Date.parse(last) < 20_000) return { fetchedAt: last, skipped: true };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("no supabase env");
  const res = await fetch(`${url}/functions/v1/iservice`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "today" }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`iservice ${res.status}`);
  return { fetchedAt: (await hisFetchedAt(today)) ?? new Date(now).toISOString() };
}

export async function hbWaitCount(now = Date.now()) {
  const day = bangkokToday(now), codes = await vaccineCodes();
  const base = rangeData(day, day, codes);
  const [m, v] = await Promise.all([visitsOnDay(day, codes, day, true, day, base), vaxVisitsOnDay(day, codes, day, base)]);
  return m.filter(medPending).length + v.filter((r) => !r.review).length;
}

export async function listBook(o: { tab: HbStaffTab; date?: string | null; q?: string; page?: number; size?: number; sort?: unknown; dir?: unknown; nolink?: boolean }, now = Date.now()) {
  const today = bangkokToday(now);
  const size = clampHbPageSize(o.size);
  const pageOf = <T,>(rows: T[], page: number) => pageOfSize(rows, page, size);
  const codes = await vaccineCodes();
  const q = (o.q ?? "").slice(0, 60);
  const page = o.page ?? 1;
  // รอบันทึกยา/วัคซีน: ทุก visit ใน HB_WAIT_DAYS วัน · ค่าเริ่มต้นวันล่าสุดก่อน · กดหัวคอลัมน์เรียงได้
  if (o.tab === "wait" || o.tab === "vaccine") {
    // เลือกวัน = เฉพาะวันนั้น (ย้อนหลังได้เกิน 30 วัน) · ไม่เลือก = ทุก visit HB_WAIT_DAYS วัน
    const day = isDate(o.date) && o.date <= today ? o.date : null;
    const from = day ?? addDays(today, -(HB_WAIT_DAYS - 1));
    const to = day ?? today;
    const sort = parseHbSort(o.sort, o.tab);
    const dir = o.dir === "asc" || o.dir === "desc" ? o.dir : HB_SORT_DEFAULT_DIR[sort];
    const base = rangeData(from, to, codes);
    const [meds, vax, fetchedAt] = await Promise.all([visitsOnDay(from, codes, to, !day, today, base), vaxVisitsOnDay(from, codes, to, base), hisFetchedAt(today)]);
    const sum = await summary(today, codes, day ? undefined : meds, day ? undefined : vax);
    const list: (WaitRow | VaxWaitRow)[] = o.tab === "wait" ? meds : vax;
    const when = (r: WaitRow | VaxWaitRow) => `${r.date} ${r.time ?? ""}`;
    // วันล่าสุดก่อนเสมอ · ในวันเดียวกัน งานที่ค้างขึ้นก่อน: รอบันทึก → รอพิมพ์ฉลาก → พิมพ์แล้ว
    const rank = (r: WaitRow | VaxWaitRow) => ("drugs" in r ? (r.asked ? -1 : r.skip && !r.review ? 2 : reviewRank(r.review)) : Number(!!r.review));
    const cmp = { date: (a: WaitRow | VaxWaitRow, b: WaitRow | VaxWaitRow) => a.date.localeCompare(b.date) || (dir === "asc" ? 1 : -1) * (rank(a) - rank(b)),
      name: (a: WaitRow | VaxWaitRow, b: WaitRow | VaxWaitRow) => sortName(a.name).localeCompare(sortName(b.name), "th"),
      status: (a: WaitRow | VaxWaitRow, b: WaitRow | VaxWaitRow) => rank(a) - rank(b) } as Record<HbSort, (a: WaitRow | VaxWaitRow, b: WaitRow | VaxWaitRow) => number>;
    const rows = list.filter((r) => matchQ(q, r.name, r.hn, ...("drugs" in r ? r.drugs : r.vaccines)))
      .sort((a, b) => (dir === "asc" ? 1 : -1) * cmp[sort](a, b) || when(b).localeCompare(when(a)));
    return { tab: o.tab, sort, dir, from, date: day, summary: sum, fetchedAt, ...pageOf(rows, page) };
  }
  // ยาใกล้หมด: คนที่ยังต้องติดต่อขึ้นก่อน (ไม่มีนัดและยังไม่กดว่าติดต่อแล้ว) แล้วเรียงตามวันหมด
  if (o.tab === "refill") {
    const list = await refillRows(await completeCourse(), now);
    const names = await patientNames(list.map((r) => r.hn));
    const sort = parseHbSort(o.sort, "refill");
    const dir = o.dir === "asc" || o.dir === "desc" ? o.dir : HB_SORT_DEFAULT_DIR[sort];
    const line = new Set((await lineLinks(list.map((r) => r.hn))).map((l) => l.hn));
    const rows = list.map((r) => ({ ...r, name: names.get(r.hn) ?? `HN ${shortHn(r.hn)}`, line: line.has(r.hn) })).filter((r) => matchQ(q, r.name, r.hn, ...r.drugs))
      .sort((a, b) => Number(!refillPending(a)) - Number(!refillPending(b)) || (dir === "asc" ? 1 : -1) * (sort === "name" ? sortName(a.name).localeCompare(sortName(b.name), "th") : a.endDate.localeCompare(b.endDate)) || a.hn.localeCompare(b.hn));
    return { tab: o.tab, sort, dir, summary: await summary(today, codes, undefined, undefined, list), ...pageOf(rows, page) };
  }
  if (o.tab === "users") return { tab: o.tab, ...(await bookUsers(q, page, size, o.sort, o.dir, o.nolink === true)), summary: await summary(today, codes) };
  // คนไข้ทั้งหมด: HN ที่ผูกกับแชท LINE · เรียงตามหัวคอลัมน์ (ค่าเริ่มต้น: ใช้สมุดล่าสุดก่อน)
  const links = await lineLinks();
  const byHn = new Map<string, { hn: string; name: string | null; linkedAt: string; accounts: Set<string> }>();
  for (const l of links) {
    const cur = byHn.get(l.hn) ?? { hn: l.hn, name: l.patientName, linkedAt: l.linkedAt, accounts: new Set<string>() };
    cur.accounts.add(l.conversationId);
    if (!cur.name && l.patientName) cur.name = l.patientName;
    if (l.linkedAt > cur.linkedAt) cur.linkedAt = l.linkedAt;
    byHn.set(l.hn, cur);
  }
  const list = [...byHn.values()];
  const missing = await patientNames(list.filter((r) => !r.name).map((r) => r.hn));
  const activity = await lastActivity(list.map((r) => subjectOfHn(r.hn)));
  const rowsAll = list.map((r) => {
    const name = r.name ?? missing.get(r.hn) ?? `HN ${shortHn(r.hn)}`;
    const act = activity.get(subjectOfHn(r.hn)) ?? null;
    return { hn: r.hn, name, accounts: r.accounts.size, linkedAt: r.linkedAt, activeAt: act && act > r.linkedAt ? act : r.linkedAt, usedAt: act };
  }).filter((r) => matchQ(q, r.name, r.hn));
  const sort = parseHbSort(o.sort, "all");
  const dir = o.dir === "asc" || o.dir === "desc" ? o.dir : HB_SORT_DEFAULT_DIR[sort];
  const cmp = ({
    active: (a: typeof rowsAll[number], b: typeof rowsAll[number]) => a.activeAt.localeCompare(b.activeAt),
    linked: (a: typeof rowsAll[number], b: typeof rowsAll[number]) => a.linkedAt.localeCompare(b.linkedAt),
    hn: (a: typeof rowsAll[number], b: typeof rowsAll[number]) => a.hn.localeCompare(b.hn),
    name: (a: typeof rowsAll[number], b: typeof rowsAll[number]) => sortName(a.name).localeCompare(sortName(b.name), "th"),
  } as Record<string, (a: typeof rowsAll[number], b: typeof rowsAll[number]) => number>)[sort] ?? (() => 0);
  rowsAll.sort((a, b) => (dir === "asc" ? 1 : -1) * cmp(a, b) || a.hn.localeCompare(b.hn));
  const paged = pageOf(rowsAll, page);
  const subjects = paged.rows.map((r) => subjectOfHn(r.hn));
  const { data: meds } = subjects.length ? await db().from("hb_meds").select("subject").in("subject", subjects).eq("active", true) : { data: [] };
  const medCount = new Map<string, number>();
  for (const m of (meds ?? []) as { subject: string }[]) medCount.set(m.subject, (medCount.get(m.subject) ?? 0) + 1);
  return {
    tab: o.tab, sort, dir, summary: await summary(today, codes), ...paged,
    rows: paged.rows.map((r) => ({ hn: r.hn, name: r.name, accounts: r.accounts, linkedAt: r.linkedAt, usedAt: r.usedAt, meds: medCount.get(subjectOfHn(r.hn)) ?? 0 })),
  };
}

// ---------------------------------------------------------------------------
// คนที่ใช้สมุด: บัญชี LINE ที่เปิดสมุดแล้ว (hb_prefs) · สมุดของใครบ้าง · ใช้ล่าสุด
// ---------------------------------------------------------------------------
export interface BookUserRow { uid: string; name: string | null; avatar: string | null; books: { label: string; hn: string | null; personId: string | null }[]; usedAt: string }
async function bookUsers(q: string, page: number, size: number, rawSort: unknown, rawDir: unknown, nolink: boolean) {
  const prefs = [...(await bookUserIds()).entries()].map(([line_user_id, updated_at]) => ({ line_user_id, updated_at }));
  const uids = prefs.map((p) => p.line_user_id);
  const { data: chs } = await db().from("channels").select("id").eq("type", "line");
  const lineCh = ((chs ?? []) as { id: string }[]).map((c) => c.id);
  const contacts = lineCh.length ? await allRows<{ id: string; external_id: string }>(uids, (part, a, b) => db().from("contacts").select("id, external_id").in("external_id", part).in("channel_id", lineCh).order("id").range(a, b)) : [];
  const convs = await allRows<{ id: string; contact_id: string }>(contacts.map((c) => c.id), (part, a, b) => db().from("conversations").select("id, contact_id").in("contact_id", part).order("id").range(a, b));
  const links = await allRows<{ conversation_id: string; hn: string; role: string | null; patient_name: string | null }>(convs.map((c) => c.id), (part, a, b) => db().from("patient_links").select("conversation_id, hn, role, patient_name").in("conversation_id", part).order("conversation_id").range(a, b));
  const people = await allRows<{ id: string; line_user_id: string; name: string; relation: string }>(uids, (part, a, b) => db().from("hb_people").select("id, line_user_id, name, relation").in("line_user_id", part).order("id").range(a, b));
  const uidOfContact = new Map(contacts.map((c) => [c.id, c.external_id]));
  const uidOfConv = new Map(convs.map((c) => [c.id, uidOfContact.get(c.contact_id)!]));
  const books = new Map<string, BookUserRow["books"]>();
  const add = (uid: string, b: BookUserRow["books"][number]) => { const l = books.get(uid) ?? []; if (!l.some((x) => x.hn === b.hn && x.personId === b.personId)) l.push(b); books.set(uid, l); };
  const hnNames = await patientNames([...new Set(links.map((l) => normalizeHn(l.hn)).filter((h): h is string => !!h))]);
  for (const l of links) {
    const uid = uidOfConv.get(l.conversation_id); const hn = normalizeHn(l.hn);
    if (uid && hn) add(uid, { label: `${l.role === "relative" ? "ญาติ" : "ตัวเอง"}: ${hnNames.get(hn) ?? l.patient_name ?? `HN ${shortHn(hn)}`}`, hn, personId: null });
  }
  const REL: Record<string, string> = { self: "ตัวเอง", child: "ลูก", parent: "พ่อแม่", spouse: "คู่สมรส", other: "ครอบครัว" };
  for (const p of people) add(p.line_user_id, { label: `${REL[p.relation] ?? "ครอบครัว"}: ${p.name}`, hn: null, personId: p.id });
  const subjectsOf = (uid: string) => (books.get(uid) ?? []).map((b) => (b.hn ? subjectOfHn(b.hn) : `p:${b.personId}`));
  const activity = await lastActivity([...new Set(uids.flatMap(subjectsOf))]);
  const known = q ? await lineIdentities(uids, false) : new Map<string, LineIdentity>();
  let rows = prefs.map((p) => {
    const used = [p.updated_at, ...subjectsOf(p.line_user_id).map((x) => activity.get(x) ?? "")].sort().at(-1)!;
    return { uid: p.line_user_id, name: null as string | null, avatar: null as string | null, books: books.get(p.line_user_id) ?? [], usedAt: used };
  }).filter((r) => !nolink || !r.books.some((b) => b.hn)).filter((r) => matchQ(q, known.get(r.uid)?.name, ...r.books.map((b) => b.label), ...r.books.map((b) => b.hn)));
  const sort = parseHbSort(rawSort, "users");
  const dir = rawDir === "asc" || rawDir === "desc" ? rawDir : HB_SORT_DEFAULT_DIR[sort];
  if (sort === "name") {
    const ids = q ? known : await lineIdentities(rows.map((r) => r.uid), false);
    rows = rows.map((r) => ({ ...r, name: ids.get(r.uid)?.name ?? null }));
    rows.sort((a, b) => (dir === "asc" ? 1 : -1) * sortName(a.name ?? "").localeCompare(sortName(b.name ?? ""), "th"));
  } else rows.sort((a, b) => (dir === "asc" ? 1 : -1) * a.usedAt.localeCompare(b.usedAt));
  const paged = pageOfSize(rows, page, size);
  const ids = await lineIdentities(paged.rows.map((r) => r.uid), true);
  return { sort, dir, ...paged, rows: paged.rows.map((r) => ({ ...r, name: ids.get(r.uid)?.name ?? null, avatar: ids.get(r.uid)?.avatar ?? null })) };
}

/** ตัวตน LINE ของบัญชี: ชื่อ/รูปจากแชทใน DocDesk ก่อน · ไม่มีแชท (ไม่เคยทัก OA) ถาม LINE (เฉพาะคนที่เป็นเพื่อน OA) · เก็บผลไว้ 10 นาที */
export interface LineIdentity { name: string | null; avatar: string | null; conversationId: string | null }
const profileCache = new Map<string, { at: number; v: { name: string | null; avatar: string | null } }>();
async function lineIdentities(userIds: string[], askLine: boolean): Promise<Map<string, LineIdentity>> {
  const out = new Map<string, LineIdentity>();
  if (!userIds.length) return out;
  const { data: chs } = await db().from("channels").select("id").eq("type", "line");
  const lineCh = ((chs ?? []) as { id: string }[]).map((c) => c.id);
  const { data: cs } = lineCh.length ? await db().from("contacts").select("id, external_id, display_name, avatar_url").in("external_id", userIds).in("channel_id", lineCh) : { data: [] };
  const contacts = (cs ?? []) as { id: string; external_id: string; display_name: string | null; avatar_url: string | null }[];
  const { data: convs } = contacts.length ? await db().from("conversations").select("id, contact_id, last_message_at").in("contact_id", contacts.map((c) => c.id)) : { data: [] };
  const convOf = new Map<string, string>();
  for (const c of ((convs ?? []) as { id: string; contact_id: string; last_message_at: string | null }[]).sort((a, b) => (a.last_message_at ?? "").localeCompare(b.last_message_at ?? ""))) convOf.set(c.contact_id, c.id);
  for (const c of contacts) out.set(c.external_id, { name: c.display_name, avatar: c.avatar_url, conversationId: convOf.get(c.id) ?? null });
  if (askLine) {
    const need = userIds.filter((u) => !out.get(u)?.name);
    await Promise.all(need.map(async (u) => {
      const hit = profileCache.get(u);
      let v = hit && Date.now() - hit.at < 10 * 60_000 ? hit.v : null;
      if (!v) {
        const { getLineProfile } = await import("./channels/line");
        const pr = await getLineProfile(u).catch(() => ({} as { displayName?: string; pictureUrl?: string }));
        v = { name: pr.displayName ?? null, avatar: pr.pictureUrl ?? null };
        if (profileCache.size > 500) profileCache.clear();
        profileCache.set(u, { at: Date.now(), v });
      }
      out.set(u, { name: v.name, avatar: out.get(u)?.avatar ?? v.avatar, conversationId: out.get(u)?.conversationId ?? null });
    }));
  }
  return out;
}

/** แผงรายละเอียดของคนที่บันทึกเอง (ไม่มี HN): ตัวตน LINE · ทุกคนในบัญชี · ยา ค่าล่าสุด วัคซีนของคนนี้ */
export async function selfPersonDetail(id: unknown, now = Date.now()) {
  if (!isId(id)) throw new HbStaffError("ไม่พบข้อมูลนี้", 404);
  const { data: row } = await db().from("hb_people").select("id, line_user_id, name, relation, created_at").eq("id", id).maybeSingle();
  const person = row as { id: string; line_user_id: string; name: string; relation: string; created_at: string } | null;
  if (!person) throw new HbStaffError("ไม่พบข้อมูลนี้", 404);
  const subject = `p:${person.id}`;
  const today = bangkokToday(now);
  const t = await thresholds();
  const [ids, { data: others }, { data: meds }, { data: vit }, { data: vax }, { data: pref }, activity] = await Promise.all([
    lineIdentities([person.line_user_id], true),
    db().from("hb_people").select("id, name, relation, created_at").eq("line_user_id", person.line_user_id).order("created_at"),
    db().from("hb_meds").select(MED_COLS).eq("subject", subject).eq("active", true).order("created_at"),
    db().from("hb_vitals").select("id, kind, sys, dia, glucose, meal, measured_at, source").eq("subject", subject).order("measured_at", { ascending: false }).limit(60),
    db().from("hb_vaccines").select("id, name, dose_no, dose_total, given_on, next_due, place, source").eq("subject", subject).order("given_on", { ascending: false }),
    db().from("hb_prefs").select("updated_at").eq("line_user_id", person.line_user_id).maybeSingle(),
    lastActivity([subject]),
  ]);
  const idn = ids.get(person.line_user_id) ?? { name: null, avatar: null, conversationId: null };
  // HN ที่บัญชีนี้ผูกแล้ว (ถ้ามี): แชท LINE ของบัญชีนี้ → patient_links
  let hns: { hn: string; name: string; role: string }[] = [];
  if (idn.conversationId) {
    const { data: ls } = await db().from("patient_links").select("hn, role, patient_name").eq("conversation_id", idn.conversationId);
    hns = ((ls ?? []) as { hn: string; role: string | null; patient_name: string | null }[]).flatMap((l) => { const hn = normalizeHn(l.hn); return hn ? [{ hn, name: l.patient_name ?? `HN ${shortHn(hn)}`, role: l.role === "relative" ? "relative" : "patient" }] : []; });
  }
  const vitals = ((vit ?? []) as VitalDb[]).map((v) => viewVital(v, t));
  const lastUsed = [activity.get(subject), (pref as { updated_at?: string } | null)?.updated_at].filter(Boolean).sort().at(-1) ?? null;
  return {
    id: person.id, name: person.name, relation: person.relation, createdAt: person.created_at, lastUsed, today,
    line: { name: idn.name, avatar: idn.avatar, conversationId: idn.conversationId },
    hns,
    people: ((others ?? []) as { id: string; name: string; relation: string; created_at: string }[]),
    meds: ((meds ?? []) as MedDbRow[]).filter((m) => !m.end_date || m.end_date >= today).map(viewMed),
    bp: vitals.find((v) => v.kind === "bp") ?? null,
    sugar: vitals.find((v) => v.kind === "sugar") ?? null,
    vitalsCount: vitals.length,
    vaccines: ((vax ?? []) as { id: string; name: string; dose_no: number; dose_total: number | null; given_on: string; next_due: string | null; place: string | null; source: "clinic" | "self" }[])
      .map((v) => ({ id: v.id, name: v.name, doseNo: v.dose_no, doseTotal: v.dose_total, givenOn: v.given_on, nextDue: v.next_due, place: v.place, source: v.source })),
  };
}
export type SelfPersonDetail = Awaited<ReturnType<typeof selfPersonDetail>>;

/** ชื่อสำหรับเรียง: ไม่นับคำนำหน้า */
const sortName = (n: string) => n.replace(/^\s*(นางสาว|นาง|นาย|น\.ส\.|ด\.ช\.|ด\.ญ\.|เด็กชาย|เด็กหญิง|mrs\.?|mr\.?|ms\.?|miss)\s*/i, "").trim();

/** บัญชี LINE ที่ใช้สมุด (เคยเปิด เคยตั้งค่า หรือเคยเพิ่มสมุดเอง) → เวลาล่าสุด */
async function bookUserIds(): Promise<Map<string, string>> {
  const [{ data: pr }, { data: op }, { data: pe }] = await Promise.all([
    db().from("hb_prefs").select("line_user_id, updated_at"),
    db().from("hb_opens").select("line_user_id, opened_at"),
    db().from("hb_people").select("line_user_id, created_at"),
  ]);
  const out = new Map<string, string>();
  const bump = (u: string, at: string) => { if (!out.has(u) || out.get(u)! < at) out.set(u, at); };
  for (const p of (pr ?? []) as { line_user_id: string; updated_at: string }[]) bump(p.line_user_id, p.updated_at);
  for (const o of (op ?? []) as { line_user_id: string; opened_at: string }[]) bump(o.line_user_id, o.opened_at);
  for (const p of (pe ?? []) as { line_user_id: string; created_at: string }[]) bump(p.line_user_id, p.created_at);
  return out;
}

/** ใช้สมุดล่าสุดต่อคน: เปิดสมุด · บันทึกค่า · กดกินยา · ยาเปลี่ยน (เปิดสมุด: ทุกช่วงเวลา · อื่น ๆ 30 วันล่าสุด) */
async function lastActivity(subjects: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!subjects.length) return out;
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const bump = (k: string, at: string | null | undefined) => { if (at && (!out.has(k) || out.get(k)! < at)) out.set(k, at); };
  const [{ data: vit }, { data: meds }, { data: opens }] = await Promise.all([
    db().from("hb_vitals").select("subject, created_at").in("subject", subjects).gte("created_at", since),
    db().from("hb_meds").select("id, subject, updated_at").in("subject", subjects),
    db().from("hb_opens").select("subject, opened_at").in("subject", subjects),
  ]);
  for (const o of (opens ?? []) as { subject: string; opened_at: string }[]) bump(o.subject, o.opened_at);
  for (const v of (vit ?? []) as { subject: string; created_at: string }[]) bump(v.subject, v.created_at);
  const medSubject = new Map<string, string>();
  for (const m of (meds ?? []) as { id: string; subject: string; updated_at: string }[]) { medSubject.set(m.id, m.subject); if (m.updated_at >= since) bump(m.subject, m.updated_at); }
  if (medSubject.size) {
    const { data: logs } = await db().from("hb_med_logs").select("med_id, taken_at").in("med_id", [...medSubject.keys()]).gte("taken_at", since);
    for (const l of (logs ?? []) as { med_id: string; taken_at: string }[]) bump(medSubject.get(l.med_id)!, l.taken_at);
  }
  return out;
}

// ---------------------------------------------------------------------------
// สมุดของคนไข้ (ตาม HN)
// ---------------------------------------------------------------------------
const MED_COLS = "id, name, dose, times, meal, start_date, end_date, source, vn, icode, remind, active, method, note, prn, alt_day, patient_times, created_by, staff_id";
interface MedDbRow { id: string; name: string; dose: string | null; times: string[]; meal: Meal; start_date: string; end_date: string | null; source: "clinic" | "self"; vn: string | null; icode: string | null; remind: boolean; active: boolean; method: string | null; note: string | null; prn: boolean | null; alt_day: boolean | null; patient_times?: boolean | null; created_by?: string | null; staff_id?: string | null }
export interface BookMed { id: string; name: string; dose: string | null; times: string[]; meal: Meal; method: string | null; note: string | null; prn: boolean; altDay: boolean; usage: string; start: string; end: string | null; source: "clinic" | "self"; vn: string | null; icode: string | null; remind: boolean; patientTimes: boolean; asks: { id: string; note: string | null; at: string }[]; noRx?: boolean }
const viewMed = (m: MedDbRow): BookMed => ({
  id: m.id, name: m.name, dose: m.dose, times: [...(m.times ?? [])].sort(), meal: m.meal, method: m.method, note: m.note, prn: !!m.prn, altDay: !!m.alt_day,
  usage: usageText(m), start: m.start_date, end: m.end_date, source: m.source, vn: m.vn, icode: m.icode, remind: m.remind, patientTimes: !!m.patient_times, asks: [],
  // ลงเองจากวิธีใช้ครั้งก่อน (ไม่ได้รับจาก EHP) และเจ้าหน้าที่ยังไม่ได้แก้ = เตือนตัวเล็กให้ตรวจกับ EHP
  noRx: m.created_by === AUTO_MEMORY && !m.staff_id,
});

interface VitalDb { id: string; kind: "bp" | "sugar"; sys: number | null; dia: number | null; glucose: number | null; meal: Meal; measured_at: string; source: "self" | "clinic" | "cgm" }
export interface BookVital { id: string; kind: "bp" | "sugar"; sys: number | null; dia: number | null; glucose: number | null; meal: Meal; at: string; source: string; level: VitalLevel; label: string }
const viewVital = (v: VitalDb, t: Thresholds): BookVital => {
  const level = v.kind === "bp" ? bpLevel(v.sys ?? 0, v.dia ?? 0, v.source, t) : sugarLevel(v.glucose ?? 0, v.meal, t);
  return { id: v.id, kind: v.kind, sys: v.sys, dia: v.dia, glucose: v.glucose, meal: v.meal, at: v.measured_at, source: v.source, level, label: levelLabel(v.kind, level) };
};
/** ค่าย้อนหลัง 90 วันของกราฟ (โหลดเมื่อกดเลือก 90 วันเท่านั้น) */
export async function bookVitals90(rawHn: unknown, now = Date.now()): Promise<BookVital[]> {
  const hn = hnOrThrow(rawHn);
  const [t, { data }] = await Promise.all([thresholds(), db().from("hb_vitals").select("id, kind, sys, dia, glucose, meal, measured_at, source").eq("subject", subjectOfHn(hn))
    .gte("measured_at", `${addDays(bangkokToday(now), -89)}T00:00:00+07:00`).order("measured_at", { ascending: false }).limit(1000)]);
  return ((data ?? []) as VitalDb[]).map((v) => viewVital(v, t));
}
export interface BookVaccine { id: string; name: string; doseNo: number; doseTotal: number | null; givenOn: string; nextDue: string | null; place: string | null; source: "clinic" | "self"; fromAppt?: boolean; fullName?: string | null }
/** ค่าที่คลินิกวัดใน visit เป็นข้อความเดียว เช่น "ความดัน 147/71 · น้ำหนัก 74 กก. · BMI 28.9" */
export function clinicVitalsText(v: { bps?: number | null; bpd?: number | null; temp?: number | null; bw?: number | null; bmi?: number | null }): string | null {
  const parts = [
    v.bps && v.bpd ? `ความดัน ${v.bps}/${v.bpd}` : null,
    v.bw ? `น้ำหนัก ${Number(v.bw)} กก.` : null,
    v.bmi ? `BMI ${Number(v.bmi)}` : null,
    v.temp ? `อุณหภูมิ ${Number(v.temp)} °C` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
export interface BookVisit { vn: string; date: string; time: string | null; doctor: string | null; diagnosis: string | null; vitals: string | null; lines: VisitDrugLine[]; review: VisitReview; pending: boolean; skip: VisitSkip; vax: BookVisitVax[]; vaxReview: VaxReview; noRx: number; printable: number; ehpWait: boolean; lastEdit: { changes: MedChange[]; at: string } | null }
/** วัคซีนใน visit + ค่าที่เติมให้ในฟอร์ม (เจ้าหน้าที่แก้ได้ทุกช่องก่อนบันทึก) */
export interface BookVisitVax { icode: string; drugName: string; name: string; recordedId: string | null; inAppt: boolean; doseNo: number; nextDue: string | null }
export interface BookBody { heightCm: number | null; estimate: number | null }
export interface BookLab { id: string; date: string | null; notifiedAt: string | null; viewedAt: string | null; hasPdf: boolean; values: "done" | "review" | "failed" | null }

export function hnOrThrow(raw: unknown): string {
  const hn = typeof raw === "string" ? normalizeHn(raw) : null;
  if (!hn) throw new HbStaffError("HN ไม่ถูกต้อง", 404);
  return hn;
}

export async function patientBook(rawHn: unknown, now = Date.now(), vaxTried = false) {
  const hn = hnOrThrow(rawHn);
  await autoRecordVisits(hn, now).catch((e) => console.error("auto record failed", e instanceof Error ? e.message : e));
  const vars = hnVariants(hn);
  const subject = subjectOfHn(hn);
  const today = bangkokToday(now), clock = bangkokClock(now);
  const since30 = addDays(today, -30);
  const [names, links, codes, t, { data: visits }, { data: meds }, { data: vitals }, { data: vax }, { data: labs }] = await Promise.all([
    patientNames([hn]),
    lineLinks([hn]),
    vaccineCodes(),
    thresholds(),
    db().from("his_visit_cache").select("vn, hn, patient_name, visit_date, visit_time, doctor_name, diagnosis, rights, age_y, bps, bpd, temp, bw, bmi").in("hn", vars).order("visit_date", { ascending: false }).limit(8),
    db().from("hb_meds").select(MED_COLS).eq("subject", subject).eq("active", true).order("created_at"),
    db().from("hb_vitals").select("id, kind, sys, dia, glucose, meal, measured_at, source").eq("subject", subject).gte("measured_at", `${since30}T00:00:00+07:00`).order("measured_at", { ascending: false }),
    db().from("hb_vaccines").select("id, name, dose_no, dose_total, given_on, next_due, place, source, vn, icode, created_by, staff_id").eq("subject", subject).order("given_on", { ascending: false }),
    db().from("lab_results").select("id, order_datetime, notified_at, first_viewed_at, pdf_path, values_status").in("patient_id", vars).not("pdf_path", "is", null).order("order_datetime", { ascending: false }).limit(5),
  ]);
  const vRows = (visits ?? []) as VisitDbRow[];
  const medRows = ((meds ?? []) as MedDbRow[]).filter((m) => !m.end_date || m.end_date >= today);
  const recent = vRows.filter((v) => v.visit_date >= since30);
  const [lines, reviews, vaxReviews, appts, logs, accounts, seriesBy, hisVax, { data: askRows }, course, stale, history, body, ekgs] = await Promise.all([
    drugLines(recent.map((v) => v.vn), codes),
    reviewsOf(recent.map((v) => v.vn)),
    vaxReviewsOf(recent.map((v) => v.vn)),
    db().from("appointments").select("appoint_date, purpose, status").in("hn", vars).gt("appoint_date", since30).in("status", ["scheduled", "confirmed", "reschedule_requested"]).order("appoint_date").then((r) => (r.data ?? []) as { appoint_date: string; purpose: string | null }[]),
    medRows.length ? db().from("hb_med_logs").select("med_id, day, slot").in("med_id", medRows.map((m) => m.id)).gte("day", addDays(today, -6)).then((r) => (r.data ?? []) as { med_id: string; day: string; slot: string }[]) : Promise.resolve([]),
    accountsOf(links),
    vaccineSeriesOf([hn]).catch(() => new Map<string, VaccineSeries[]>()),
    hisVaccineRows(hn).catch(() => []),
    db().from("hb_med_requests").select("id, vn, icode, med_id, kind, note, created_at").eq("subject", subject).eq("status", "open"),
    completeCourse(), staleDays(),
    visitHistoryOfHn(hn, 100).catch((): VisitHistory => ({ hn, total: 0, visits: [] })),
    bodyOf(subject, hn),
    ekgOfHns([hn]).catch(() => []),
  ]);
  const vns = recent.map((v) => v.vn);
  const ehpWait = new Set<string>();
  const [ehp, bookedRows, edits] = await Promise.all([
    ehpDiffsOf(vns, lines, ehpWait),
    allRows<{ vn: string }>(vns, (part, a, b) => db().from("hb_meds").select("vn").eq("subject", subject).eq("source", "clinic").eq("active", true).not("icode", "is", null).in("vn", part).order("id").range(a, b)),
    allRows<{ vn: string; changes: MedChange[]; created_at: string }>(vns, (part, a, b) => db().from("hb_visit_med_edits").select("vn, changes, created_at").in("vn", part).order("created_at", { ascending: false }).range(a, b)),
  ]);
  const recordedIcodes = new Map<string, Set<string>>();
  for (const m of medRows) if (m.vn && m.icode) (recordedIcodes.get(m.vn) ?? recordedIcodes.set(m.vn, new Set()).get(m.vn)!).add(m.icode);
  const vaxDb = (vax ?? []) as { id: string; name: string; dose_no: number; given_on: string; vn: string | null; icode: string | null; created_by?: string | null; staff_id?: string | null }[];
  const apptSeries = seriesBy.get(hn.replace(/^0+/, "")) ?? [];
  const apptGiven = vaxGivenOn(seriesRows(apptSeries));
  // เข็มที่: นับจากทุกแหล่ง (สมุด + นัดชุดวัคซีน + ประวัติจ่ายยาใน iService) · นัดเข็มถัดไป: นัดแรกหลัง visit ที่เป็นเรื่องวัคซีน/เข็ม
  const vaxHistory: VaxDose[] = [
    ...vaxDb.map((x) => ({ name: x.name, givenOn: x.given_on, doseNo: x.dose_no })),
    ...[...seriesRows(apptSeries), ...hisVax].map((x) => ({ name: x.name, givenOn: x.givenOn, doseNo: x.doseNo })),
  ];
  const nextGuess = (after: string) => appts.find((a) => a.appoint_date > after && /วัคซีน|vaccin|เข็ม/i.test(a.purpose ?? ""))?.appoint_date ?? null;
  // คำขอจากคนไข้: ใส่วิธีกินยาจาก visit (setup) · แก้วิธีกินยาในสมุด (change) · ยาที่ต้องกินจนหมด
  const asks = (askRows ?? []) as { id: string; vn: string | null; icode: string | null; med_id: string | null; kind: "setup" | "change"; note: string | null; created_at: string }[];
  const setupAsked = new Set(asks.filter((a) => a.kind === "setup").map((a) => `${a.vn}:${a.icode}`));
  const changeAsks = new Map<string, { id: string; note: string | null; at: string }[]>();
  for (const a of asks) if (a.kind === "change" && a.med_id) (changeAsks.get(a.med_id) ?? changeAsks.set(a.med_id, []).get(a.med_id)!).push({ id: a.id, note: a.note, at: a.created_at });
  // วิธีใช้ที่จำไว้ของยาใน visit ที่ยังรอบันทึก: เติมในหน้ากำหนดวิธีใช้ยา + คำนวณว่ายาหมดแล้วหรือยัง
  const openVns = new Set(recent.filter((v) => !reviews.get(v.vn)).map((v) => v.vn));
  const openIcodes = [...openVns].flatMap((vn) => (lines.get(vn) ?? []).filter((l) => !l.vaccine).map((l) => l.icode));
  const [presets, mineAll] = await Promise.all([presetsOf(openIcodes), personPlansOf([subject], openIcodes, today)]);
  const mine = mineAll.get(subject) ?? {};
  const bookVisits: BookVisit[] = recent.flatMap((v) => {
    const ls = (lines.get(v.vn) ?? []).map((l) => ({ ...l, recorded: !!recordedIcodes.get(v.vn)?.has(l.icode), asked: setupAsked.has(`${v.vn}:${l.icode}`), course: isCompleteCourse(l.name, course) }));
    if (!medLines(ls).length && !vaxLines(ls).length) return [];
    const review = withEhp(reviews.get(v.vn) ?? null, ehp.get(v.vn)?.size);
    const lastEdit = edits.find((e) => e.vn === v.vn);
    const vaxRec = new Set(vaxDb.flatMap((x) => (x.vn === v.vn && x.icode ? [x.icode] : [])));
    const { review: vaxReview, inAppt } = vaxVisitState(vaxLines(ls), vaxReviews.get(v.vn) ?? null, vaxRec, apptGiven.get(v.visit_date));
    const vaxOf = vaxLines(ls).map((l): BookVisitVax => {
      const rec = vaxDb.find((x) => x.vn === v.vn && x.icode === l.icode);
      const name = l.vaxName ?? l.name;
      return { icode: l.icode, drugName: l.name, name, recordedId: rec?.id ?? null, inAppt: inAppt.has(l.icode), doseNo: nextDoseNo(vaxHistory, vaccineGroupOf(l.name, name), v.visit_date), nextDue: nextGuess(v.visit_date) };
    });
    // คนไข้ขอวิธีกินยาจาก visit นี้ = ยังต้องบันทึกเสมอ
    const skip = review || ls.some((l) => l.asked) ? null : visitSkip(v.visit_date, medLines(ls), withPerson(presets, mine), today, stale);
    return [{ ehpWait: ehpWait.has(v.vn), printable: bookedRows.filter((m) => m.vn === v.vn).length, lastEdit: lastEdit ? { changes: lastEdit.changes, at: lastEdit.created_at } : null, vax: vaxOf, vaxReview, vn: v.vn, date: v.visit_date, time: v.visit_time, doctor: v.doctor_name, diagnosis: v.diagnosis ?? null, vitals: clinicVitalsText(v), lines: ls, review, skip, noRx: medRows.filter((m) => m.vn === v.vn && m.created_by === AUTO_MEMORY && !m.staff_id).length, pending: !review && !skip && medLines(ls).length > 0 && v.visit_date >= addDays(today, -(PENDING_DAYS - 1)) }];
  });
  // วัคซีนที่ยังไม่ลงสมุด หรือ iService เอาออกแล้ว: ลง/เอาออกให้เอง แล้วอ่านใหม่ครั้งเดียว (ปกติไม่มี ไม่เสียเวลาเพิ่ม)
  if (!vaxTried && (bookVisits.some((v) => v.vax.length && !v.vaxReview) || vaxDb.some((x) => x.created_by === AUTO_VAX && !x.staff_id && x.vn && lines.get(x.vn)?.length && !lines.get(x.vn)!.some((l) => l.icode === x.icode)))) {
    const n = await autoRecordVaccines(hn, now).catch((e) => { console.error("auto vaccine failed", e instanceof Error ? e.message : e); return 0; });
    if (n) return patientBook(rawHn, now, true);
  }
  const latest = vRows[0];
  const bookVitals = ((vitals ?? []) as VitalDb[]).map((v) => viewVital(v, t));
  const lite: MedLite[] = medRows.map((m) => ({ id: m.id, name: m.name, dose: m.dose, times: m.times ?? [], meal: m.meal, start_date: m.start_date, end_date: m.end_date, active: m.active, prn: m.prn, alt_day: m.alt_day }));
  return {
    hn, subject, today,
    name: names.get(hn) ?? latest?.patient_name?.trim() ?? links.find((l) => l.patientName)?.patientName ?? `HN ${shortHn(hn)}`,
    age: vRows.find((v) => v.age_y != null)?.age_y ?? null,
    rights: vRows.find((v) => v.rights)?.rights ?? null,
    accounts,
    visits: bookVisits,
    meds: medRows.map((m) => ({ ...viewMed(m), asks: changeAsks.get(m.id) ?? [] })),
    presets, personPlans: mine, staleDays: stale,
    vitals: bookVitals,
    adherence: adherence(lite, logs, today, clock),
    // วัคซีนในสมุด + เข็มจากนัดชุดวัคซีน (ระบบนัด) · ใหม่สุดก่อน
    vaccines: numberDoses(mergeVaccines(((vax ?? []) as { id: string; name: string; dose_no: number; dose_total: number | null; given_on: string; next_due: string | null; place: string | null; source: "clinic" | "self" }[])
      .map((v): BookVaccine => ({ id: v.id, name: v.source === "clinic" ? vaccineGroupOf(v.name, v.name) : v.name, fullName: v.name, doseNo: v.dose_no, doseTotal: v.dose_total, givenOn: v.given_on, nextDue: v.next_due, place: v.place, source: v.source })), joinClinicRows(apptSeries, hisVax)) as BookVaccine[])
      .sort((a, b) => b.givenOn.localeCompare(a.givenOn) || b.doseNo - a.doseNo),
    labs: ((labs ?? []) as { id: string; order_datetime: string | null; notified_at: string | null; first_viewed_at: string | null; pdf_path: string | null; values_status: "done" | "review" | "failed" | null }[])
      .map((l) => ({ id: l.id, date: l.order_datetime, notifiedAt: l.notified_at, viewedAt: l.first_viewed_at, hasPdf: !!l.pdf_path, values: l.values_status })),
    ekgs,
    // ใช้นับเข็มในฟอร์มเพิ่มวัคซีน
    vaxHistory,
    // ประวัติการมาทั้งหมด (เหมือนแผงแชท) · ยาที่ได้แต่ละครั้ง
    history,
    thresholds: t,
    body,
  };
}
export type PatientBook = Awaited<ReturnType<typeof patientBook>>;

/** บัญชี LINE ที่เปิดสมุดของ HN นี้ได้: ชื่อใน LINE + เป็นคนไข้เอง/ญาติ + แชทที่เปิดได้ */
async function accountsOf(links: LineLink[]) {
  if (!links.length) return [];
  const { data: convs } = await db().from("conversations").select("id, contact_id").in("id", links.map((l) => l.conversationId));
  const cIds = [...new Set(((convs ?? []) as { contact_id: string }[]).map((c) => c.contact_id))];
  const { data: contacts } = cIds.length ? await db().from("contacts").select("id, display_name").in("id", cIds) : { data: [] };
  const nameOf = new Map(((contacts ?? []) as { id: string; display_name: string | null }[]).map((c) => [c.id, c.display_name]));
  const contactOf = new Map(((convs ?? []) as { id: string; contact_id: string }[]).map((c) => [c.id, c.contact_id]));
  return links.sort((a, b) => (a.role === b.role ? a.linkedAt.localeCompare(b.linkedAt) : a.role === "patient" ? -1 : 1))
    .map((l) => ({ conversationId: l.conversationId, role: l.role, name: nameOf.get(contactOf.get(l.conversationId) ?? "") ?? null }));
}

// ---------------------------------------------------------------------------
// บันทึกยา
// ---------------------------------------------------------------------------
export const AUTO_RX = "auto:rx", AUTO_MEMORY = "auto:memory";
/** วัคซีนที่ระบบลงจากรายการจ่ายใน iService เอง */
const AUTO_VAX = "auto:his";
const AUTO_DAYS = 3;
type AutoRow = { id: string; icode: string | null; created_by: string | null; staff_id: string | null; active: boolean; dose: string | null; method: string | null; meal: Meal; times: string[] | null; prn: boolean | null; alt_day: boolean | null; note: string | null; start_date: string; end_date: string | null };

/**
 * ลงยาจาก visit เข้าสมุดให้เอง ไม่ต้องกดบันทึก (พิมพ์ฉลากได้ทันที)
 * เฉพาะยาที่ได้วิธีใช้จากหมอ (EHP) · ไม่ได้รับ = รอบันทึก (ช่องเติมจากที่คนนี้ได้ครั้งก่อนให้)
 * ยาครบทุกตัวแล้วเท่านั้นจึงถือว่าบันทึกแล้ว (รอพิมพ์ฉลาก)
 * หมอแก้ทีหลัง = แก้ตาม · หมอลบยา = เอาออก · เจ้าหน้าที่แก้เองแล้ว (staff_id) = ไม่ทับ · ไม่มีวิธีใช้ให้เติมเลย = รอบันทึกแบบเดิม
 */
export async function autoRecordVisits(rawHn: unknown, now = Date.now()): Promise<number> {
  const hn = normalizeHn(typeof rawHn === "string" ? rawHn : null);
  if (!hn) return 0;
  const today = bangkokToday(now);
  const subject = subjectOfHn(hn);
  await dropTelemedDuplicates(hn, addDays(today, -(AUTO_DAYS - 1)));
  const { data: vdata } = await db().from("his_visit_cache").select("vn, hn, visit_date, visit_time, doctor_name").in("hn", hnVariants(hn)).gte("visit_date", addDays(today, -(AUTO_DAYS - 1))).lte("visit_date", today);
  const visits = (vdata ?? []) as VisitDbRow[];
  if (!visits.length) return 0;
  const vns = visits.map((v) => v.vn);
  const [codes, reviews] = await Promise.all([vaccineCodes(), reviewsOf(vns)]);
  const lines = await drugLines(vns, codes);
  const meds = visits.map((v) => ({ v, ls: medLines(lines.get(v.vn)) })).filter((x) => x.ls.length && reviews.get(x.v.vn)?.status !== "none");
  if (!meds.length) return 0;
  const icodes = meds.flatMap((x) => x.ls.map((l) => l.icode));
  const [course, { data: rdata }, { data: adata }] = await Promise.all([
    completeCourse(),
    db().from("hb_meds").select("id, icode, vn, created_by, staff_id, active, dose, method, meal, times, prn, alt_day, note, start_date, end_date").eq("subject", subject).eq("source", "clinic").in("vn", meds.map((x) => x.v.vn)),
    db().from("hb_med_requests").select("id, vn, icode").eq("subject", subject).eq("kind", "setup").eq("status", "open"),
  ]);
  const rows = (rdata ?? []) as (AutoRow & { vn: string })[];
  const asks = (adata ?? []) as { id: string; vn: string | null; icode: string | null }[];
  let changed = 0;
  // หมอแก้หรือเพิ่มยาหลังพิมพ์ฉลากไปแล้ว: ฉลากตัวนั้นต้องพิมพ์ใหม่ (ยังไม่ได้รัน migration 101 = ข้ามไป)
  const relabel = async (vn: string, icode: string) => { if (reviews.get(vn)?.printed) await db().from("hb_meds").update({ relabel: true }).eq("vn", vn).eq("icode", icode).eq("source", "clinic"); };
  const printedVns = meds.map((x) => x.v.vn).filter((vn) => reviews.get(vn)?.printed);
  const { data: ldata } = printedVns.length ? await db().from("hb_meds").select("id, vn, icode, qty, label_qty, relabel").in("vn", printedVns).eq("source", "clinic").eq("active", true) : { data: [] };
  for (const m of (ldata ?? []) as { id: string; vn: string; icode: string | null; qty: number | string | null; label_qty: number | string | null; relabel: boolean | null }[]) {
    const l = meds.find((x) => x.v.vn === m.vn)?.ls.find((x) => x.icode === m.icode);
    // จำนวนบนฉลากไม่ตรงกับ EHP แล้ว (ยาที่เจ้าหน้าที่แก้จำนวนเองไม่นับ)
    if (m.relabel || m.qty != null || m.label_qty == null || l?.qty == null || Number(m.label_qty) === l.qty) continue;
    await db().from("hb_meds").update({ relabel: true }).eq("id", m.id);
    changed++;
  }
  for (const { v, ls } of meds) {
    const hasRx = ls.some((l) => l.rx);
    for (const l of ls) {
      const old = rows.find((r) => r.vn === v.vn && r.icode === l.icode);
      const auto = !old || (!old.staff_id && (old.created_by === AUTO_RX || old.created_by === AUTO_MEMORY));
      if (!auto) continue;
      const rx = l.rx && l.usage ? l.usage : null;
      if (!rx) continue;
      const src: Plan = rxPlan(rx, l.unit);
      const days = autoDays(l.qty, l.unit, src.dose, src.times.length, src);
      const note = src.note || (isCompleteCourse(l.name, course) ? COMPLETE_COURSE_NOTE : "");
      const body = { dose: src.dose, method: src.method, meal: src.meal, times: src.prn ? [] : src.times, prn: src.prn, altDay: src.altDay, note, days };
      if (checkPlan(body)) continue;
      const plan = planRow(body, v.visit_date);
      const by = AUTO_RX;
      const at = new Date(now).toISOString();
      if (old) {
        const same = old.active && old.created_by === by && (old.dose ?? null) === plan.dose && (old.method ?? null) === plan.method && (old.meal ?? null) === plan.meal
          && JSON.stringify([...(old.times ?? [])].sort()) === JSON.stringify(plan.times) && !!old.prn === plan.prn && !!old.alt_day === plan.alt_day
          && (old.note ?? null) === plan.note && old.start_date === plan.start_date && (old.end_date ?? null) === plan.end_date;
        if (same) continue;
        await db().from("hb_meds").update({ ...plan, active: true, created_by: by, updated_at: at }).eq("id", old.id);
      } else {
        const asked = asks.filter((a) => a.vn === v.vn && a.icode === l.icode).map((a) => a.id);
        const { error } = await db().from("hb_meds").insert({ subject, name: l.name, ...plan, source: "clinic", vn: v.vn, icode: l.icode, remind: asked.length > 0 && !plan.prn, active: true, created_by: by });
        if (error) continue;
        if (asked.length) await db().from("hb_med_requests").update({ status: "done", done_at: at }).in("id", asked);
      }
      await relabel(v.vn, l.icode);
      changed++;
    }
    // หมอลบยาออกจากใบสั่งใน EHP: เอายาที่ระบบลงให้เองออก
    if (hasRx) {
      const gone = rows.filter((r) => r.vn === v.vn && r.active && !r.staff_id && r.created_by === AUTO_RX && !ls.some((l) => l.icode === r.icode && l.rx)).map((r) => r.id);
      if (gone.length) { await db().from("hb_meds").update({ active: false, updated_at: new Date(now).toISOString() }).in("id", gone); changed += gone.length; }
    }
    if (!reviews.get(v.vn)) {
      const { data: have } = await db().from("hb_meds").select("icode").eq("vn", v.vn).eq("source", "clinic").eq("active", true);
      const got = new Set(((have ?? []) as { icode: string | null }[]).map((m) => m.icode));
      const count = got.size;
      if (ls.every((l) => got.has(l.icode))) await db().from("hb_visit_reviews").upsert({ vn: v.vn, hn, visit_date: v.visit_date, status: "recorded", med_count: count, reviewed_by: null, reviewed_at: new Date(now).toISOString() }, { onConflict: "vn" });
    }
  }
  return changed;
}

export async function visitOf(hn: string, vn: unknown): Promise<VisitDbRow> {
  if (!isId(vn)) throw new HbStaffError("ไม่พบ visit นี้", 404);
  const { data } = await db().from("his_visit_cache").select("vn, hn, visit_date, visit_time, doctor_name").eq("vn", vn).maybeSingle();
  const v = data as VisitDbRow | null;
  if (!v || normalizeHn(v.hn) !== hn) throw new HbStaffError("ไม่พบ visit นี้ของคนไข้", 404);
  return v;
}

export function planRow(p: Record<string, unknown>, start: string) {
  const bad = checkPlan(p);
  if (bad) throw new HbStaffError(bad);
  const prn = p.prn === true;
  const times = prn ? [] : [...new Set((Array.isArray(p.times) ? p.times : []).filter(isTime))].sort();
  const days = p.days === "" || p.days == null ? null : Number(p.days);
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim() : null);
  const method = text(p.method) ?? "รับประทาน";
  return {
    dose: text(p.dose), method, note: text(p.note), prn, alt_day: !prn && p.altDay === true,
    meal: method === "รับประทาน" && (p.meal === "before" || p.meal === "after") ? p.meal : null,
    times, start_date: start, end_date: endDateOf(start, days),
  };
}
/** ยาที่ยังไม่มี preset: ครั้งแรกที่บันทึกเป็น preset ของยานี้ · มีแล้วไม่ทับ (แก้รายคนจำไว้ที่ยาของคนนั้นเอง) */
async function rememberPreset(icode: string, name: string, row: ReturnType<typeof planRow>, staffId: string) {
  const plan: Plan = { dose: row.dose ?? "", method: row.method, meal: row.meal as Meal, times: row.times, prn: row.prn, altDay: row.alt_day, note: row.note ?? "" };
  await db().from("hb_drug_presets").upsert([{ icode, name, plan, updated_by: staffId, updated_at: new Date().toISOString() }], { onConflict: "icode", ignoreDuplicates: true });
}

export async function setReview(vn: string, hn: string, visitDate: string, staffId: string, status: "recorded" | "none") {
  const { count } = await db().from("hb_meds").select("id", { count: "exact", head: true }).eq("vn", vn).eq("source", "clinic").eq("active", true);
  const { error } = await db().from("hb_visit_reviews").upsert({ vn, hn, visit_date: visitDate, status, med_count: status === "none" ? 0 : count ?? 0, reviewed_by: staffId, reviewed_at: new Date().toISOString() }, { onConflict: "vn" });
  if (error) throw new HbStaffError("บันทึกไม่สำเร็จ", 500);
}

/** บันทึกยา 1 รายการจาก visit (กดบันทึกทีละยาใน "กำหนดวิธีใช้ยา") · last = ยาตัวสุดท้ายของชุด → ปิดงาน visit */
export async function recordVisitMed(staffId: string, rawHn: unknown, b: Record<string, unknown>) {
  const hn = hnOrThrow(rawHn);
  const v = await visitOf(hn, b.vn);
  if (!isId(b.icode)) throw new HbStaffError("ไม่พบยานี้ใน visit", 404);
  const { data: line } = await db().from("his_visit_drug_cache").select("icode, drug_name").eq("vn", v.vn).eq("icode", b.icode).maybeSingle();
  const l = line as { icode: string; drug_name: string } | null;
  if (!l) throw new HbStaffError("ไม่พบยานี้ใน visit", 404);
  if (isVaccineLine(l.icode, l.drug_name, await vaccineCodes())) throw new HbStaffError("รายการนี้เป็นวัคซีน ไม่ต้องบันทึกเป็นยา");
  const plan = planRow(b, v.visit_date);
  const subject = subjectOfHn(hn);
  if (!plan.note && isCompleteCourse(normalizeDrugName(l.drug_name), await completeCourse())) plan.note = COMPLETE_COURSE_NOTE;
  // คนไข้ขอแจ้งเตือนยานี้ไว้ = เปิดเตือนให้เลยเมื่อเจ้าหน้าที่ใส่วิธีกินแล้ว
  const { data: askedRows } = await db().from("hb_med_requests").select("id").eq("subject", subject).eq("vn", v.vn).eq("icode", l.icode).eq("kind", "setup").eq("status", "open");
  const askedIds = ((askedRows ?? []) as { id: string }[]).map((r) => r.id);
  const { data: existing } = await db().from("hb_meds").select("id").eq("subject", subject).eq("vn", v.vn).eq("icode", l.icode).eq("source", "clinic").maybeSingle();
  const now = new Date().toISOString();
  const res = existing
    ? await db().from("hb_meds").update({ ...plan, active: true, staff_id: staffId, updated_at: now }).eq("id", (existing as { id: string }).id).select(MED_COLS).maybeSingle()
    : await db().from("hb_meds").insert({ subject, name: normalizeDrugName(l.drug_name), ...plan, source: "clinic", vn: v.vn, icode: l.icode, remind: askedIds.length > 0 && !plan.prn, active: true, created_by: `staff:${staffId}`, staff_id: staffId }).select(MED_COLS).maybeSingle();
  if (res.error || !res.data) throw new HbStaffError("บันทึกยาไม่สำเร็จ", 500);
  await rememberPreset(l.icode, normalizeDrugName(l.drug_name), plan, staffId).catch(() => {});
  if (askedIds.length) {
    await db().from("hb_med_requests").update({ status: "done", done_by: staffId, done_at: new Date().toISOString() }).in("id", askedIds);
    if (existing && !plan.prn) await db().from("hb_meds").update({ remind: true }).eq("id", (existing as { id: string }).id);
  }
  if (b.last === true) await setReview(v.vn, hn, v.visit_date, staffId, "recorded");
  return viewMed(res.data as MedDbRow);
}

/** visit นี้ไม่มียาที่ต้องบันทึก (ใบรับรองแพทย์ ยาที่ไม่ได้จ่ายจริง ฯลฯ) */
export async function markNoMeds(staffId: string, rawHn: unknown, vn: unknown) {
  const hn = hnOrThrow(rawHn);
  const v = await visitOf(hn, vn);
  await setReview(v.vn, hn, v.visit_date, staffId, "none");
}

/** กลับมาแก้ visit ที่ปิดงานแล้ว (ยาที่บันทึกไว้ยังอยู่) */
export async function reopenVisit(rawHn: unknown, vn: unknown) {
  const hn = hnOrThrow(rawHn);
  const v = await visitOf(hn, vn);
  await db().from("hb_visit_reviews").delete().eq("vn", v.vn);
}

/** เพิ่มยาที่คลินิกสั่งโดยไม่มี visit (เช่น ยาเดิมที่คนไข้ใช้ต่อเนื่อง) */
export async function addStaffMed(staffId: string, rawHn: unknown, b: Record<string, unknown>, now = Date.now()) {
  const hn = hnOrThrow(rawHn);
  const name = typeof b.name === "string" ? normalizeDrugName(b.name) : "";
  if (!name) throw new HbStaffError("กรอกชื่อยา");
  const start = isDate(b.start) ? b.start : bangkokToday(now);
  const plan = planRow(b, start);
  const { data, error } = await db().from("hb_meds").insert({ subject: subjectOfHn(hn), name, ...plan, source: "clinic", remind: false, active: true, created_by: `staff:${staffId}`, staff_id: staffId }).select(MED_COLS).maybeSingle();
  if (error || !data) throw new HbStaffError("บันทึกยาไม่สำเร็จ", 500);
  return viewMed(data as MedDbRow);
}

/** แก้วิธีใช้ หรือหยุดยา (เฉพาะยาที่คลินิกสั่ง · ยาที่คนไข้บันทึกเอง และสวิตช์เตือน LINE เป็นของคนไข้) */
export async function updateStaffMed(staffId: string, rawHn: unknown, b: Record<string, unknown>) {
  const hn = hnOrThrow(rawHn);
  if (!isId(b.id)) throw new HbStaffError("ไม่พบยานี้", 404);
  const { data } = await db().from("hb_meds").select(MED_COLS + ", subject").eq("id", b.id).maybeSingle();
  const m = data as (MedDbRow & { subject: string }) | null;
  if (!m || m.subject !== subjectOfHn(hn)) throw new HbStaffError("ไม่พบยานี้", 404);
  if (m.source !== "clinic") throw new HbStaffError("ยาที่คนไข้บันทึกเอง แก้ได้จากสมุดของคนไข้เท่านั้น", 403);
  const now = new Date().toISOString();
  const patch = b.stop === true ? { active: false } : planRow(b, isDate(b.start) ? b.start : m.start_date);
  const { data: out, error } = await db().from("hb_meds").update({ ...patch, staff_id: staffId, updated_at: now }).eq("id", m.id).select(MED_COLS).maybeSingle();
  if (error || !out) throw new HbStaffError("บันทึกไม่สำเร็จ", 500);
  await db().from("hb_med_requests").update({ status: "done", done_by: staffId, done_at: now }).eq("med_id", m.id).eq("status", "open");
  // ยาจาก visit: จำค่าใน EHP ตอนที่แก้ไว้เทียบทีหลัง · พิมพ์ฉลากไปแล้ว = ต้องพิมพ์ใหม่ (ยังไม่ได้รัน migration 101 = ข้ามไป)
  if (m.vn && m.icode) {
    const [line, rv] = await Promise.all([drugLines([m.vn], []).then((x) => x.get(m.vn!)?.find((l) => l.icode === m.icode)), reviewsOf([m.vn])]);
    await db().from("hb_meds").update({ his_base: { line: line ? hisLineOf(line) : null }, ...(b.stop !== true && rv.get(m.vn)?.printed ? { relabel: true } : {}) }).eq("id", m.id);
  }
  if (m.vn && b.stop === true) {
    const { data: r } = await db().from("hb_visit_reviews").select("vn, visit_date, status").eq("vn", m.vn).maybeSingle();
    const rv = r as { vn: string; visit_date: string; status: "recorded" | "none" } | null;
    if (rv?.status === "recorded") await setReview(rv.vn, hn, rv.visit_date, staffId, "recorded");
  }
  return viewMed(out as MedDbRow);
}

// ---------------------------------------------------------------------------
// วัคซีน (เจ้าหน้าที่เพิ่ม/แก้ได้เฉพาะรายการของคลินิก)
// ---------------------------------------------------------------------------
function vaccineRow(b: Record<string, unknown>) {
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  if (!name) throw new HbStaffError("กรอกชื่อวัคซีน");
  if (!isDate(b.givenOn)) throw new HbStaffError("กรอกวันที่ฉีด");
  const doseNo = Number(b.doseNo ?? 1), doseTotal = b.doseTotal === "" || b.doseTotal == null ? null : Number(b.doseTotal);
  if (!Number.isInteger(doseNo) || doseNo < 1 || doseNo > 99) throw new HbStaffError("เข็มที่ต้องเป็น 1–99");
  if (doseTotal !== null && (!Number.isInteger(doseTotal) || doseTotal < doseNo || doseTotal > 99)) throw new HbStaffError("จำนวนเข็มทั้งหมดไม่ถูกต้อง");
  const nextDue = isDate(b.nextDue) ? b.nextDue : null;
  if (nextDue && nextDue <= b.givenOn) throw new HbStaffError("วันนัดเข็มถัดไปต้องหลังวันที่ฉีด");
  return { name, dose_no: doseNo, dose_total: doseTotal, given_on: b.givenOn, next_due: nextDue, place: "แฮปปี้เวลล์ คลินิกเวชกรรม" };
}
export async function saveStaffVaccine(staffId: string, rawHn: unknown, b: Record<string, unknown>) {
  const hn = hnOrThrow(rawHn);
  const row = vaccineRow(b);
  const subject = subjectOfHn(hn);
  if (b.id !== undefined) {
    if (!isId(b.id)) throw new HbStaffError("ไม่พบรายการนี้", 404);
    const { data } = await db().from("hb_vaccines").select("id, subject, source, vn").eq("id", b.id).maybeSingle();
    const v = data as { id: string; subject: string; source: string; vn: string | null } | null;
    if (!v || v.subject !== subject) throw new HbStaffError("ไม่พบรายการนี้", 404);
    if (v.source !== "clinic") throw new HbStaffError("วัคซีนที่คนไข้บันทึกเอง แก้ได้จากสมุดของคนไข้เท่านั้น", 403);
    if (b.remove === true) {
      await db().from("hb_vaccines").delete().eq("id", v.id);
      // ลบเข็มที่มาจาก visit = ไม่ต้องบันทึก (ไม่งั้นระบบจะลงกลับให้เอง) · กด "แก้" ที่ visit ให้ลงใหม่ได้
      if (v.vn) {
        const { data: vi } = await db().from("his_visit_cache").select("visit_date").eq("vn", v.vn).maybeSingle();
        await setVaxReview(v.vn, hn, (vi as { visit_date: string } | null)?.visit_date ?? row.given_on, staffId, "none");
      }
      return null;
    }
    await db().from("hb_vaccines").update({ ...row, staff_id: staffId }).eq("id", v.id);
    return v.id;
  }
  // จาก visit: ผูก VN + รหัสยา (1 แถวต่อวัคซีนใน visit) แล้วปิดงานวัคซีนของ visit นั้น
  let from: { vn: string; icode: string; visitDate: string } | null = null;
  if (b.vn !== undefined) {
    const v = await visitOf(hn, b.vn);
    if (!isId(b.icode)) throw new HbStaffError("ไม่พบวัคซีนนี้ใน visit", 404);
    const { data: line } = await db().from("his_visit_drug_cache").select("icode").eq("vn", v.vn).eq("icode", b.icode).maybeSingle();
    if (!line) throw new HbStaffError("ไม่พบวัคซีนนี้ใน visit", 404);
    const { data: dup } = await db().from("hb_vaccines").select("id").eq("vn", v.vn).eq("icode", b.icode).maybeSingle();
    if (dup) throw new HbStaffError("วัคซีนนี้ของ visit นี้บันทึกไปแล้ว แก้ได้ที่รายการวัคซีนในสมุด", 409);
    from = { vn: v.vn, icode: b.icode, visitDate: v.visit_date };
  }
  const { data, error } = await db().from("hb_vaccines").insert({ subject, ...row, source: "clinic", created_by: `staff:${staffId}`, staff_id: staffId, ...(from ? { vn: from.vn, icode: from.icode } : {}) }).select("id").maybeSingle();
  if (error || !data) throw new HbStaffError("บันทึกไม่สำเร็จ", 500);
  if (from) await setVaxReview(from.vn, hn, from.visitDate, staffId, "recorded");
  return (data as { id: string }).id;
}

/** นัดเข็มถัดไปที่ใส่ให้เอง: ต้องเป็นนัดของวัคซีนตัวนั้น · นัดบอกแค่ "วัคซีน" ใช้ได้เมื่อ visit มีวัคซีนตัวเดียว */
function nextDueFor(appts: { appoint_date: string; purpose: string | null }[], after: string, group: string, single: boolean): string | null {
  return appts.find((a) => {
    const p = a.purpose ?? "";
    if (a.appoint_date <= after || !(/วัคซีน|vaccin|เข็ม/i.test(p) || vaccineGroupOf(p, ""))) return false;
    const g = vaccineGroupOf(p, "");
    return g ? g === group : single;
  })?.appoint_date ?? null;
}

/**
 * ลงวัคซีนจาก visit เข้าสมุดให้เอง (30 วัน) พร้อมเลขเข็มที่นับจากประวัติ
 * มีในนัดชุดแล้ว / กดไม่ต้องบันทึก = ไม่ลง · iService เอาวัคซีนออก = เอาที่ระบบลงไว้ออก (ที่เจ้าหน้าที่แก้แล้วไม่แตะ)
 */
export async function autoRecordVaccines(rawHn: unknown, now = Date.now()): Promise<number> {
  const hn = normalizeHn(typeof rawHn === "string" ? rawHn : null);
  if (!hn) return 0;
  const today = bangkokToday(now), vars = hnVariants(hn), subject = subjectOfHn(hn);
  const { data: vdata } = await db().from("his_visit_cache").select("vn, hn, visit_date, visit_time, doctor_name").in("hn", vars).gte("visit_date", addDays(today, -(HB_WAIT_DAYS - 1))).lte("visit_date", today).order("visit_date");
  const visits = (vdata ?? []) as VisitDbRow[];
  if (!visits.length) return 0;
  const vns = visits.map((v) => v.vn);
  const [lines, reviews, { data: vax }, { data: appts }, seriesBy, hisVax] = await Promise.all([
    drugLines(vns, await vaccineCodes()), vaxReviewsOf(vns),
    db().from("hb_vaccines").select("id, name, dose_no, given_on, vn, icode, created_by, staff_id").eq("subject", subject),
    db().from("appointments").select("appoint_date, purpose, status").in("hn", vars).gt("appoint_date", visits[0].visit_date).in("status", ["scheduled", "confirmed", "reschedule_requested"]).order("appoint_date"),
    vaccineSeriesOf([hn]), hisVaccineRows(hn),
  ]);
  const have = (vax ?? []) as { id: string; name: string; dose_no: number; given_on: string; vn: string | null; icode: string | null; created_by: string | null; staff_id: string | null }[];
  let changed = 0;
  const gone = have.filter((x) => x.vn && x.created_by === AUTO_VAX && !x.staff_id && lines.get(x.vn)?.length && !lines.get(x.vn)!.some((l) => l.icode === x.icode)).map((x) => x.id);
  if (gone.length) { await db().from("hb_vaccines").delete().in("id", gone); changed += gone.length; }
  const series = seriesRows(seriesBy.get(hn.replace(/^0+/, "")) ?? []), given = vaxGivenOn(series);
  const history: VaxDose[] = [...have.filter((x) => !gone.includes(x.id)).map((x) => ({ name: x.name, givenOn: x.given_on, doseNo: x.dose_no })), ...[...series, ...hisVax].map((x) => ({ name: x.name, givenOn: x.givenOn, doseNo: x.doseNo }))];
  for (const v of visits) {
    const vx = vaxLines(lines.get(v.vn)), stored = reviews.get(v.vn) ?? null;
    if (!vx.length || stored?.status === "none") continue;
    const recorded = new Set(have.flatMap((x) => (x.vn === v.vn && x.icode ? [x.icode] : [])));
    const { inAppt } = vaxVisitState(vx, stored, recorded, given.get(v.visit_date));
    for (const l of vx) {
      if (recorded.has(l.icode) || inAppt.has(l.icode)) continue;
      const name = l.vaxName ?? l.name, group = vaccineGroupOf(l.name, name);
      const doseNo = Math.min(99, nextDoseNo(history, group, v.visit_date));
      // เปิดพร้อมกันหลายเครื่อง: unique (vn, icode) กันลงซ้ำ
      const { error } = await db().from("hb_vaccines").insert({ subject, name, dose_no: doseNo, dose_total: null, given_on: v.visit_date, next_due: nextDueFor((appts ?? []) as { appoint_date: string; purpose: string | null }[], v.visit_date, group, vx.length === 1), place: "แฮปปี้เวลล์ คลินิกเวชกรรม", source: "clinic", created_by: AUTO_VAX, vn: v.vn, icode: l.icode });
      if (error) continue;
      history.push({ name: group, givenOn: v.visit_date, doseNo });
      changed++;
    }
  }
  return changed;
}

async function setVaxReview(vn: string, hn: string, visitDate: string, staffId: string, status: "recorded" | "none") {
  const { count } = await db().from("hb_vaccines").select("id", { count: "exact", head: true }).eq("vn", vn);
  const { error } = await db().from("hb_vaccine_reviews").upsert({ vn, hn, visit_date: visitDate, status, vax_count: count ?? 0, reviewed_by: staffId, reviewed_at: new Date().toISOString() }, { onConflict: "vn" });
  if (error) throw new HbStaffError("บันทึกไม่สำเร็จ", 500);
}
/** visit นี้ไม่ต้องบันทึกวัคซีน (ที่เหลือ) เข้าสมุด · เข็มที่บันทึกไปแล้วยังอยู่ */
export async function markNoVaccines(staffId: string, rawHn: unknown, vn: unknown) {
  const hn = hnOrThrow(rawHn);
  const v = await visitOf(hn, vn);
  await setVaxReview(v.vn, hn, v.visit_date, staffId, "none");
}
/** กลับมาแก้งานวัคซีนของ visit (เข็มที่บันทึกไว้ยังอยู่) */
export async function reopenVaccines(rawHn: unknown, vn: unknown) {
  const hn = hnOrThrow(rawHn);
  const v = await visitOf(hn, vn);
  await db().from("hb_vaccine_reviews").delete().eq("vn", v.vn);
}

// ---------------------------------------------------------------------------
// กล่องในแผงข้อมูลลูกค้า (แชท)
// ---------------------------------------------------------------------------
export interface PanelData {
  collapsed: boolean;
  hn: string | null;
  pending: number;
  alert: { kind: "bp" | "sugar"; value: string; label: string; level: VitalLevel; at: string; count7: number } | null;
  bp: { value: string; label: string; level: VitalLevel; at: string; avg7: string | null } | null;
  sugar: { value: string; label: string; level: VitalLevel; at: string; meal: Meal } | null;
  adherence: Adherence;
  vaccine: { name: string; doseNo: number; due: string } | null;
  lab: { date: string | null; sentAt: string | null; viewedAt: string | null; abnormal: { name: string; text: string; unit: string; level: "high" | "veryHigh" | "low" | "abn" | "ok" }[] } | null;
  meds: { name: string; usage: string; source: "clinic" | "self"; remind: boolean; prn: boolean }[];
}

export async function panelCollapsed(staffId: string): Promise<boolean> {
  const { data, error } = await db().from("user_preferences").select("hb_panel_collapsed").eq("user_id", staffId).maybeSingle();
  return !error && (data as { hb_panel_collapsed?: boolean } | null)?.hb_panel_collapsed === true;
}
export async function setPanelCollapsed(staffId: string, collapsed: boolean) {
  const { error } = await db().from("user_preferences").upsert({ user_id: staffId, hb_panel_collapsed: collapsed, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new HbStaffError("บันทึกไม่สำเร็จ", 500);
}

const bpText = (v: { sys: number | null; dia: number | null }) => `${v.sys}/${v.dia}`;

/** HN หลักของแชท (เหมือนกล่องประวัติที่คลินิก) · แชทที่ไม่ใช่ LINE = ไม่มีสมุด */
async function mainHnOf(conversationId: string): Promise<string | null> {
  const { data: conv } = await db().from("conversations").select("channel_id, contacts(hn)").eq("id", conversationId).maybeSingle();
  const c = conv as { channel_id: string; contacts: { hn?: string | null } | { hn?: string | null }[] | null } | null;
  if (!c) return null;
  const { data: ch } = await db().from("channels").select("type").eq("id", c.channel_id).maybeSingle();
  if ((ch as { type?: string } | null)?.type !== "line") return null;
  const { data: links } = await db().from("patient_links").select("hn, role, linked_at").eq("conversation_id", conversationId);
  const ls = ((links ?? []) as { hn: string; role: string | null; linked_at: string }[]).sort((a, b) => b.linked_at.localeCompare(a.linked_at));
  if (!ls.length) return null;
  const contact = Array.isArray(c.contacts) ? c.contacts[0] : c.contacts;
  const pref = contact?.hn ? normalizeHn(contact.hn) : null;
  const main = ls.find((l) => pref && normalizeHn(l.hn) === pref) ?? ls.find((l) => l.role !== "relative") ?? ls[0];
  return normalizeHn(main.hn);
}

export async function panelData(staffId: string, conversationId: string, now = Date.now()): Promise<PanelData | null> {
  const [hn, collapsed] = await Promise.all([mainHnOf(conversationId), panelCollapsed(staffId)]);
  if (!hn) return null;
  const b = await patientBook(hn, now);
  const today = b.today, since7 = addDays(today, -6);
  const dayOf = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);
  const within7 = b.vitals.filter((v) => dayOf(v.at) >= since7);
  const bad = within7.filter((v) => v.level !== "ok");
  const lastBad = bad[0] ?? null;
  const bps = b.vitals.filter((v) => v.kind === "bp");
  const bp7 = within7.filter((v) => v.kind === "bp");
  const sug = b.vitals.find((v) => v.kind === "sugar") ?? null;
  const avg = (n: number[]) => Math.round(n.reduce((s, x) => s + x, 0) / n.length);
  const nextVax = b.vaccines.filter((v) => v.nextDue && v.nextDue >= today).sort((a, z) => a.nextDue!.localeCompare(z.nextDue!))[0] ?? null;
  return {
    collapsed, hn,
    pending: b.visits.filter((v) => v.pending).length,
    alert: lastBad ? { kind: lastBad.kind, value: lastBad.kind === "bp" ? bpText(lastBad) : String(lastBad.glucose), label: lastBad.label, level: lastBad.level, at: lastBad.at, count7: bad.filter((v) => v.kind === lastBad.kind).length } : null,
    bp: bps[0] ? { value: bpText(bps[0]), label: bps[0].label, level: bps[0].level, at: bps[0].at, avg7: bp7.length > 1 ? `${avg(bp7.map((v) => v.sys ?? 0))}/${avg(bp7.map((v) => v.dia ?? 0))}` : null } : null,
    sugar: sug ? { value: String(sug.glucose), label: sug.label, level: sug.level, at: sug.at, meal: sug.meal } : null,
    adherence: b.adherence,
    vaccine: nextVax ? { name: nextVax.name, doseNo: nextVax.doseNo + 1, due: nextVax.nextDue! } : null,
    lab: b.labs[0] ? { date: b.labs[0].date, sentAt: b.labs[0].notifiedAt, viewedAt: b.labs[0].viewedAt, abnormal: await abnormalValues(b.labs[0].id).catch(() => []) } : null,
    meds: b.meds.map((m) => ({ name: m.name, usage: m.usage, source: m.source, remind: m.remind, prn: m.prn })),
  };
}

/** เจ้าหน้าที่แก้ส่วนสูงของคนไข้ (ว่าง = ล้างค่า) */
export async function saveStaffHeight(staffId: string, rawHn: unknown, b: Record<string, unknown>) {
  const hn = hnOrThrow(rawHn);
  const subject = subjectOfHn(hn);
  if (b.height === "" || b.height === null) { await db().from("hb_body").delete().eq("subject", subject); return; }
  const h = parseHeight(b.height);
  if (h == null) throw new HbStaffError("ส่วนสูงต้องอยู่ระหว่าง 50–250 ซม.");
  const { error } = await db().from("hb_body").upsert({ subject, height_cm: h, updated_by: `staff:${staffId}`, updated_at: new Date().toISOString() }, { onConflict: "subject" });
  if (error) throw new HbStaffError("บันทึกไม่สำเร็จ", 500);
}
