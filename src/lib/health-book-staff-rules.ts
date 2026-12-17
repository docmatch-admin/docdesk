/**
 * สมุดสุขภาพ ฝั่งเจ้าหน้าที่: กติกาที่ใช้ได้ทั้งหน้าเว็บและ server (ไม่มี I/O) · ทดสอบใน scripts/health-book-staff.test.mjs
 */
import { isTime, medDueOn, SLOT_PRESETS, type MedLite } from "./health-book-rules";

const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_WEEKDAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** "17 ธ.ค. 2569" */
export function thDateFull(day: string): string {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return `${d} ${TH_MONTHS[m - 1]} ${y + 543}`;
}
/** "พ. 23 ธ.ค. 2569" */
export const thDateWeekday = (day: string) => `${TH_WEEKDAY[weekday(day)]} ${thDateFull(day)}`;
/** "17 ธ.ค." (ปีเดียวกับ today) หรือ "17 ธ.ค. 68" */
export function thDateShort(day: string, today: string): string {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return `${d} ${TH_MONTHS[m - 1]}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${String((y + 543) % 100).padStart(2, "0")}`}`;
}
/** "วันนี้ 07:40" · "เมื่อวาน 20:10" · "15 ธ.ค. 08:00" (เวลาไทย) */
export function whenShort(iso: string, today: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3600_000).toISOString();
  const day = d.slice(0, 10), t = d.slice(11, 16);
  if (day === today) return `วันนี้ ${t}`;
  if (day === addDays(today, -1)) return `เมื่อวาน ${t}`;
  return `${thDateShort(day, today)} ${t}`;
}

// ---------------------------------------------------------------------------
// กำหนดวิธีใช้ยา
// ---------------------------------------------------------------------------
export type Meal = "before" | "after" | null;
export const MEAL_OPTIONS: { value: "after" | "before" | ""; label: string }[] = [
  { value: "after", label: "หลังอาหาร" }, { value: "before", label: "ก่อนอาหาร" }, { value: "", label: "ไม่ระบุ" },
];
export const TIME_PRESETS = SLOT_PRESETS.map((p) => ({ time: p.time, label: p.label }));

/** ขนาดยาที่เป็นตัวเลขต้นข้อความ: "1 เม็ด" → 1 · "1/2 เม็ด" → 0.5 · "1.5" → 1.5 · อ่านไม่ได้ = null */
export function doseAmount(dose: string | null | undefined): number | null {
  const t = (dose ?? "").trim();
  const frac = t.match(/^(\d+)\s*\/\s*(\d+)/);
  if (frac) { const v = Number(frac[1]) / Number(frac[2]); return Number.isFinite(v) && v > 0 ? v : null; }
  const n = t.match(/^\d+(\.\d+)?/);
  const v = n ? Number(n[0]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** หน่วยที่นับเป็นเม็ด (ใช้ตั้งค่าเริ่มต้น "1 เม็ด" และคำนวณจำนวนวัน) */
const COUNT_UNITS = /^(TAB|TABS|CAP|CAPS|TABLET|CAPSULE|เม็ด|แคปซูล)$/i;
export const isCountUnit = (unit: string | null | undefined) => COUNT_UNITS.test((unit ?? "").trim());
export const defaultDose = (unit: string | null | undefined) => (isCountUnit(unit) ? "1 เม็ด" : "");

/**
 * จำนวนวันจากจำนวนที่จ่าย: จำนวน ÷ (ขนาดต่อครั้ง × ครั้งต่อวัน) ปัดขึ้น
 * ใช้ได้เฉพาะยาที่นับเป็นเม็ด และขนาดยาอ่านเป็นตัวเลขได้ · ไม่งั้นคืน null (ให้เจ้าหน้าที่กรอกเอง)
 */
export function autoDays(qty: number | null | undefined, unit: string | null | undefined, dose: string | null | undefined, timesPerDay: number): number | null {
  const per = doseAmount(dose);
  if (!qty || qty <= 0 || !per || timesPerDay <= 0 || !isCountUnit(unit)) return null;
  return Math.max(1, Math.ceil(qty / (per * timesPerDay) - 1e-9));
}

/** วันสุดท้าย = วันเริ่ม + จำนวนวัน − 1 · ไม่มีจำนวนวัน = ใช้ต่อเนื่อง (null) */
export const endDateOf = (start: string, days: number | null | undefined) => (days && days > 0 ? addDays(start, Math.round(days) - 1) : null);

/** ข้อความใต้ฟอร์ม: "21 CAP ÷ วันละ 3 ครั้ง = 7 วัน · รับประทานถึง พ. 23 ธ.ค. 2569" */
export function daysNote(p: { qty: number | null; unit: string | null; dose: string; times: number; days: number | null; start: string; auto: boolean }): string {
  const tail = "ยาที่ใช้ต่อเนื่อง ให้เว้นจำนวนวันว่างไว้";
  if (!p.days) return `ใช้ต่อเนื่อง ไม่มีวันสิ้นสุด · ${tail}`;
  const end = thDateWeekday(endDateOf(p.start, p.days)!);
  if (p.auto && p.qty) {
    const per = doseAmount(p.dose) ?? 1;
    const perText = per === 1 ? `วันละ ${p.times} ครั้ง` : `ครั้งละ ${per} × วันละ ${p.times} ครั้ง`;
    return `${fmtQty(p.qty)} ${p.unit ?? ""} ÷ ${perText} = ${p.days} วัน · รับประทานถึง ${end} · ${tail}`.replace(/\s+/g, " ");
  }
  return `รับประทาน ${p.days} วัน ถึง ${end} · ${tail}`;
}
const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** "1 เม็ด หลังอาหาร เช้า กลางวัน เย็น" */
export function usageText(m: { dose: string | null; meal: Meal; times: string[] }): string {
  const names = [...m.times].filter(isTime).sort().map((t) => TIME_PRESETS.find((p) => p.time === t)?.label ?? t);
  return [m.dose?.trim(), m.meal === "before" ? "ก่อนอาหาร" : m.meal === "after" ? "หลังอาหาร" : "", names.join(" ")].filter(Boolean).join(" ");
}

export interface MedPlanInput { dose?: unknown; meal?: unknown; times?: unknown; days?: unknown }
/** ตรวจค่าที่เจ้าหน้าที่กรอก คืนข้อความผิดหรือ null */
export function checkPlan(p: MedPlanInput): string | null {
  const times = Array.isArray(p.times) ? p.times.filter(isTime) : [];
  if (!times.length) return "เลือกเวลารับประทานอย่างน้อย 1 เวลา";
  if (typeof p.dose === "string" && p.dose.length > 40) return "ขนาดยายาวเกินไป";
  if (p.meal !== undefined && p.meal !== null && p.meal !== "" && p.meal !== "before" && p.meal !== "after") return "การรับประทานไม่ถูกต้อง";
  if (p.days !== undefined && p.days !== null && p.days !== "") {
    const d = Number(p.days);
    if (!Number.isInteger(d) || d < 1 || d > 365) return "จำนวนวันต้องเป็น 1–365 หรือเว้นว่าง";
  }
  return null;
}

// ---------------------------------------------------------------------------
// การรับประทานยาครบ (นับเฉพาะมื้อที่ถึงเวลาแล้ว)
// ---------------------------------------------------------------------------
export interface Adherence { expected: number; taken: number; missed: number; pct: number | null; lastMissed: { day: string; slot: string } | null }
export interface DayLog { med_id: string; day: string; slot: string }
export function adherence(meds: MedLite[], logs: DayLog[], today: string, clock: string, days = 7): Adherence {
  const taken = new Set(logs.map((l) => `${l.med_id}|${l.slot}|${l.day}`));
  let expected = 0, got = 0;
  let lastMissed: Adherence["lastMissed"] = null;
  for (let i = days - 1; i >= 0; i--) {
    const day = addDays(today, -i);
    for (const m of meds) {
      if (!medDueOn(m, day)) continue;
      for (const t of [...new Set(m.times)].filter(isTime).sort()) {
        if (day === today && t > clock) continue;
        expected++;
        if (taken.has(`${m.id}|${t}|${day}`)) got++;
        else if (!lastMissed || `${day} ${t}` > `${lastMissed.day} ${lastMissed.slot}`) lastMissed = { day, slot: t };
      }
    }
  }
  return { expected, taken: got, missed: expected - got, pct: expected ? Math.round((got / expected) * 100) : null, lastMissed };
}

// ---------------------------------------------------------------------------
// หน้ารายการ
// ---------------------------------------------------------------------------
export type HbStaffTab = "wait" | "vaccine" | "self" | "all";
export const HB_STAFF_TABS: { key: HbStaffTab; label: string }[] = [
  { key: "wait", label: "รอบันทึกยา" }, { key: "vaccine", label: "วัคซีนอัตโนมัติ" }, { key: "self", label: "บันทึกเอง (ไม่มี HN)" }, { key: "all", label: "คนไข้ทั้งหมด" },
];
export const parseHbTab = (v: unknown): HbStaffTab => (HB_STAFF_TABS.some((t) => t.key === v) ? (v as HbStaffTab) : "wait");
export const HB_PAGE_SIZE = 12;

/** สถานะของ visit ในสมุด */
export type VisitReview = { status: "recorded" | "none"; count: number } | null;
export const reviewLabel = (r: VisitReview) => (!r ? "รอบันทึกยา" : r.status === "none" ? "ไม่มียาที่ต้องบันทึก" : `บันทึกแล้ว ${r.count} รายการ`);
export const reviewClass = (r: VisitReview) => (!r ? "wait" : r.status === "none" ? "" : "ok");

/** visit ที่ยังรอบันทึกยาจะนับเป็น "รอ" แค่ช่วงนี้ (visit เก่ากว่านี้ก่อนเริ่มใช้สมุดไม่ค้างเป็นงาน) */
export const PENDING_DAYS = 7;

// ---------------------------------------------------------------------------
// ตั้งค่า: รหัสยาที่นับเป็นวัคซีน
// ---------------------------------------------------------------------------
export interface VaccineCode { icode: string; name: string }
export function normalizeVaccineCodes(v: unknown): VaccineCode[] {
  const out: VaccineCode[] = [];
  const seen = new Set<string>();
  for (const x of Array.isArray(v) ? v : []) {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const icode = String(o.icode ?? "").trim().slice(0, 20);
    const name = String(o.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!/^[\w-]+$/.test(icode) || !name || seen.has(icode)) continue;
    seen.add(icode);
    out.push({ icode, name });
  }
  return out.slice(0, 200);
}

/**
 * ค่าตั้งต้นจากวิธีใช้ใน iService (เจ้าหน้าที่ต้องตรวจทุกช่องก่อนบันทึก · อ่านไม่ออก = เว้นว่างให้เลือกเอง)
 * "รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง หลังอาหาร เช้า กลางวัน เย็น" → 1 เม็ด · หลังอาหาร · 08:00 12:00 18:00
 */
export function guessPlan(usage: string | null | undefined, unit: string | null | undefined): { dose: string; meal: Meal; times: string[] } {
  const u = (usage ?? "").replace(/\s+/g, " ");
  const n = u.match(/ครั้งละ\s*(\d+(?:\.\d+)?|\d+\s*\/\s*\d+|ครึ่ง)\s*(เม็ด|แคปซูล|ซีซี|มล\.?|ช้อนชา|ช้อนโต๊ะ)?/);
  const amount = n ? (n[1] === "ครึ่ง" ? "1/2" : n[1].replace(/\s+/g, "")) : null;
  const dose = amount ? `${amount} ${n![2] === "แคปซูล" ? "เม็ด" : n![2] ?? (isCountUnit(unit) ? "เม็ด" : "")}`.trim() : defaultDose(unit);
  const meal: Meal = /ก่อนอาหาร/.test(u) ? "before" : /หลังอาหาร/.test(u) ? "after" : null;
  const named = [
    { re: /เช้า/, t: "08:00" }, { re: /กลางวัน|เที่ยง/, t: "12:00" }, { re: /เย็น/, t: "18:00" }, { re: /ก่อนนอน/, t: "21:00" },
  ].filter((x) => x.re.test(u)).map((x) => x.t);
  if (named.length) return { dose, meal, times: named };
  const per = u.match(/วันละ\s*(\d)\s*ครั้ง/)?.[1] ?? (/วันละครั้ง/.test(u) ? "1" : null);
  const byCount: Record<string, string[]> = { "1": ["08:00"], "2": ["08:00", "18:00"], "3": ["08:00", "12:00", "18:00"], "4": ["08:00", "12:00", "18:00", "21:00"] };
  return { dose, meal, times: per ? byCount[per] ?? [] : [] };
}
