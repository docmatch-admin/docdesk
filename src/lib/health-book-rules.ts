/**
 * สมุดสุขภาพ: กฎที่ไม่แตะฐานข้อมูล (เทสต์ใน scripts/health-book.test.mjs)
 * - เกณฑ์ความดัน/น้ำตาล (ค่าเริ่มต้น แก้ได้ในตั้งค่า DocDesk: settings.health_book_thresholds)
 * - มื้อยาของวัน + สถานะแต่ละมื้อ
 * - ตรวจค่าที่คนไข้กรอก
 */

export interface Thresholds {
  bpHome: { highSys: number; highDia: number; veryHighSys: number; veryHighDia: number; lowSys: number; lowDia: number };
  bpClinic: { highSys: number; highDia: number };
  sugar: { low: number; beforeMax: number; afterMax: number; veryHigh: number };
}
export const DEFAULT_THRESHOLDS: Thresholds = {
  bpHome: { highSys: 135, highDia: 85, veryHighSys: 180, veryHighDia: 110, lowSys: 90, lowDia: 60 },
  bpClinic: { highSys: 140, highDia: 90 },
  sugar: { low: 70, beforeMax: 130, afterMax: 180, veryHigh: 250 },
};

/** ค่าจาก settings ที่อาจไม่ครบ → เติมค่าเริ่มต้น (ตัวเลขผิดรูปใช้ค่าเริ่มต้น) */
export function mergeThresholds(v: unknown): Thresholds {
  const src = (v && typeof v === "object" ? v : {}) as Record<string, Record<string, unknown> | undefined>;
  const pick = <T extends Record<string, number>>(def: T, o: Record<string, unknown> | undefined): T => {
    const out = { ...def };
    for (const k of Object.keys(def)) {
      const n = Number(o?.[k]);
      if (Number.isFinite(n) && n > 0) (out as Record<string, number>)[k] = n;
    }
    return out;
  };
  return { bpHome: pick(DEFAULT_THRESHOLDS.bpHome, src.bpHome), bpClinic: pick(DEFAULT_THRESHOLDS.bpClinic, src.bpClinic), sugar: pick(DEFAULT_THRESHOLDS.sugar, src.sugar) };
}

/** ok = ปกติ/ในเกณฑ์ · high = สูง · veryHigh = สูงมาก ควรพบแพทย์ · low = ต่ำ (ทุกที่ใช้ 4 ระดับนี้ สีตาม levelTone) */
export type VitalLevel = "ok" | "high" | "veryHigh" | "low";

/** ความดัน: วัดที่บ้านใช้เกณฑ์บ้าน · วัดที่คลินิกใช้เกณฑ์คลินิก (สูงมากใช้เกณฑ์เดียวกับบ้าน) */
export function bpLevel(sys: number, dia: number, source: "self" | "clinic" | "cgm" = "self", t: Thresholds = DEFAULT_THRESHOLDS): VitalLevel {
  if (sys >= t.bpHome.veryHighSys || dia >= t.bpHome.veryHighDia) return "veryHigh";
  const hi = source === "clinic" ? t.bpClinic : t.bpHome;
  if (sys >= hi.highSys || dia >= hi.highDia) return "high";
  // ต่ำ: ตัวบนต่ำกว่าเกณฑ์ หรือตัวล่างต่ำกว่าเกณฑ์ (ใช้เกณฑ์เดียวทั้งบ้านและคลินิก)
  if (sys < t.bpHome.lowSys || dia < t.bpHome.lowDia) return "low";
  return "ok";
}

/** น้ำตาล: ต่ำกว่าเกณฑ์ต่ำ = ต่ำ · ก่อนอาหารเกิน beforeMax / หลังอาหารเกิน afterMax = สูง · ถึง veryHigh = สูงมาก */
export function sugarLevel(glucose: number, meal: "before" | "after" | null, t: Thresholds = DEFAULT_THRESHOLDS): VitalLevel {
  if (glucose < t.sugar.low) return "low";
  if (glucose >= t.sugar.veryHigh) return "veryHigh";
  const max = meal === "after" ? t.sugar.afterMax : t.sugar.beforeMax;
  return glucose > max ? "high" : "ok";
}

export const levelLabel = (kind: "bp" | "sugar", l: VitalLevel) =>
  l === "ok" ? (kind === "bp" ? "ปกติ" : "ในเกณฑ์") : l === "high" ? "สูง" : l === "low" ? "ต่ำ" : "สูงมาก ควรพบแพทย์";

/**
 * ข้อความจาก iService: ตัดเครื่องหมายไทยที่ลอยอยู่ไม่มีตัวอักษรนำ (เช่น พินทุ "ฺ" ที่พิมพ์ติดมาใน "ฺฺJAR")
 * เครื่องหมายบน/ล่าง/วรรณยุกต์ต้องตามหลังพยัญชนะไทยเท่านั้น
 */
export const cleanHisText = (s: string | null | undefined) =>
  (s ?? "").replace(/(^|[^\u0E01-\u0E2E\u0E31-\u0E3A\u0E47-\u0E4E])[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]+/g, "$1").replace(/\s+/g, " ").trim();
/** ชื่อยาเก็บ/แสดงเป็นตัวพิมพ์ใหญ่เสมอ · ช่องว่างซ้อนเหลือช่องเดียว */
export const normalizeDrugName = (s: string) => cleanHisText(s).toUpperCase().slice(0, 120);

export const SLOT_PRESETS = [
  { time: "08:00", label: "เช้า" },
  { time: "12:00", label: "กลางวัน" },
  { time: "18:00", label: "เย็น" },
  { time: "21:00", label: "ก่อนนอน" },
] as const;

/** ชื่อมื้อตามเวลา: ก่อน 11:00 เช้า · ก่อน 15:00 กลางวัน · ก่อน 20:00 เย็น · ที่เหลือก่อนนอน */
export function slotLabel(time: string): string {
  const h = Number(time.slice(0, 2));
  return h < 11 ? "ยาเช้า" : h < 15 ? "ยากลางวัน" : h < 20 ? "ยาเย็น" : "ยาก่อนนอน";
}

export const isTime = (s: unknown): s is string => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export interface MedLite { id: string; name: string; dose: string | null; times: string[]; meal: "before" | "after" | null; start_date: string; end_date: string | null; active: boolean; prn?: boolean | null; alt_day?: boolean | null }
export interface LogLite { med_id: string; slot: string; taken_at: string }
export interface DoseItem { medId: string; name: string; dose: string | null; taken: boolean; takenAt: string | null }
export type SlotState = "done" | "now" | "next";
export interface Slot { time: string; label: string; meal: "before" | "after" | null; items: DoseItem[]; state: SlotState; doneAt: string | null }

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);
/** ใช้ได้ในวันนี้ (active และอยู่ในช่วงวันเริ่ม-วันสุดท้าย) */
export const medActiveOn = (m: MedLite, day: string) => m.active && m.start_date <= day && (!m.end_date || m.end_date >= day);
/**
 * ยาที่ต้องกินตามเวลาในวันนี้: ยาใช้เมื่อมีอาการไม่มีมื้อ (ไม่เตือน ไม่นับ % ใช้ยาครบ)
 * วันเว้นวัน = วันเริ่ม วันที่ 3 วันที่ 5 …
 */
export const medDueOn = (m: MedLite, day: string) => medActiveOn(m, day) && !m.prn && (!m.alt_day || dayDiff(m.start_date, day) % 2 === 0);

/**
 * มื้อยาของวัน เรียงตามเวลา
 * - done: ทุกตัวในมื้อกดแล้ว (doneAt = เวลากดตัวสุดท้าย)
 * - now: มื้อแรกที่ยังไม่ครบและถึงเวลาแล้ว · ถ้ายังไม่ถึงเวลามื้อไหนเลย ใช้มื้อถัดไปที่ยังไม่ครบ
 * - next: มื้อที่เหลือ
 */
export function daySlots(meds: MedLite[], logs: LogLite[], day: string, clock: string): Slot[] {
  const taken = new Map(logs.map((l) => [`${l.med_id}|${l.slot}`, l.taken_at]));
  const byTime = new Map<string, DoseItem[]>();
  const meals = new Map<string, Set<string>>();
  for (const m of meds) {
    if (!medDueOn(m, day)) continue;
    for (const t of [...new Set(m.times)].filter(isTime)) {
      const at = taken.get(`${m.id}|${t}`) ?? null;
      (byTime.get(t) ?? byTime.set(t, []).get(t)!).push({ medId: m.id, name: m.name, dose: m.dose, taken: !!at, takenAt: at });
      (meals.get(t) ?? meals.set(t, new Set()).get(t)!).add(m.meal ?? "");
    }
  }
  const slots: Slot[] = [...byTime.keys()].sort().map((time) => {
    const items = byTime.get(time)!.sort((a, b) => a.name.localeCompare(b.name));
    const ms = meals.get(time)!;
    const meal = ms.size === 1 ? ((([...ms][0] || null) as "before" | "after" | null)) : null;
    const done = items.every((i) => i.taken);
    const doneAt = done ? items.map((i) => i.takenAt!).sort().at(-1)! : null;
    return { time, label: slotLabel(time), meal, items, state: done ? "done" : "next", doneAt };
  });
  const open = slots.filter((s) => s.state !== "done");
  const due = open.filter((s) => s.time <= clock);
  const now = due[0] ?? open[0];
  if (now) now.state = "now";
  return slots;
}

export const mealText = (m: "before" | "after" | null) => (m === "before" ? "ก่อนอาหาร" : m === "after" ? "หลังอาหาร" : "");

/** ตรวจค่าความดัน/ชีพจร/น้ำตาลที่กรอก คืนข้อความผิดหรือ null */
export function checkBp(sys: unknown, dia: unknown, pulse: unknown): string | null {
  const s = Number(sys), d = Number(dia), p = pulse === null || pulse === undefined || pulse === "" ? null : Number(pulse);
  if (!Number.isInteger(s) || s < 50 || s > 260) return "ตัวบนต้องอยู่ระหว่าง 50–260";
  if (!Number.isInteger(d) || d < 30 || d > 180) return "ตัวล่างต้องอยู่ระหว่าง 30–180";
  if (d >= s) return "ตัวล่างต้องน้อยกว่าตัวบน";
  if (p !== null && (!Number.isInteger(p) || p < 30 || p > 220)) return "ชีพจรต้องอยู่ระหว่าง 30–220";
  return null;
}
export function checkSugar(g: unknown): string | null {
  const n = Number(g);
  return Number.isInteger(n) && n >= 20 && n <= 600 ? null : "น้ำตาลต้องอยู่ระหว่าง 20–600";
}

/** HN สำหรับแสดง: ตัด 0 ข้างหน้า */
export const shortHn = (hn: string) => hn.replace(/^0+/, "") || "0";

export const subjectOfHn = (hn: string) => `hn:${hn}`;
export const subjectOfPerson = (id: string) => `p:${id}`;
export function parseSubject(s: unknown): { kind: "hn"; hn: string } | { kind: "p"; id: string } | null {
  if (typeof s !== "string") return null;
  const m = /^hn:(\d{9})$/.exec(s);
  if (m) return { kind: "hn", hn: m[1] };
  const p = /^p:([0-9a-f-]{36})$/i.exec(s);
  return p ? { kind: "p", id: p[1].toLowerCase() } : null;
}

export type HomeCardId = "meds" | "lab" | "appt" | "bp" | "sugar" | "vaccine" | "labtrend";
export const HOME_CARDS: HomeCardId[] = ["meds", "lab", "appt", "bp", "sugar", "vaccine", "labtrend"];
/** ลำดับ/เปิดปิดการ์ดหน้าแรกที่คนไข้ตั้ง (ค่าแปลก ๆ ตัดทิ้ง) · การ์ดที่ยังไม่มีในค่าเดิม (เช่นการ์ดใหม่) แทรกตามตำแหน่งมาตรฐานแบบเปิด */
export function normalizeHomeCards(v: unknown): { id: HomeCardId; on: boolean }[] {
  const out: { id: HomeCardId; on: boolean }[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const id = (x as { id?: unknown })?.id;
    if (HOME_CARDS.includes(id as HomeCardId) && !out.some((o) => o.id === id)) out.push({ id: id as HomeCardId, on: (x as { on?: unknown }).on !== false });
  }
  HOME_CARDS.forEach((id, i) => {
    if (out.some((o) => o.id === id)) return;
    // แทรกต่อจากการ์ดมาตรฐานตัวก่อนหน้าที่มีอยู่ ไม่มีเลยใส่หน้าสุด
    const prev = HOME_CARDS.slice(0, i).reverse().find((p) => out.some((o) => o.id === p));
    const at = prev ? out.findIndex((o) => o.id === prev) + 1 : 0;
    out.splice(at, 0, { id, on: true });
  });
  return out;
}

/** วันที่ไทยสั้น "17 ธ.ค." / มีปีถ้าไม่ใช่ปีนี้ "15 พ.ค. 69" */
const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_MONTHS_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
export function thShortDate(day: string, today?: string): string {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  const yy = today && today.slice(0, 4) === day.slice(0, 4) ? "" : ` ${String((y + 543) % 100).padStart(2, "0")}`;
  return `${d} ${TH_MONTHS[m - 1]}${yy}`;
}
export function thLongDate(day: string): string {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return `${d} ${TH_MONTHS_FULL[m - 1]} ${y + 543}`;
}
export const thMonthYear = (day: string) => {
  const [y, m] = day.slice(0, 7).split("-").map(Number);
  return `${TH_MONTHS_FULL[m - 1]} ${y + 543}`;
};

/** ส่วนสูง (ซม.) ที่ตรวจแล้ว: 50–250 · คืน null ถ้าไม่ใช่ตัวเลขในช่วงนี้ (ว่าง = ล้างค่า ไม่ผ่านฟังก์ชันนี้) */
export function parseHeight(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d{2,3}(\.\d)?\s*$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 50 && n <= 250 ? Math.round(n * 10) / 10 : null;
}

/** ส่วนสูงประมาณ (ซม., ปัดจำนวนเต็ม) จากน้ำหนักและ BMI ที่คลินิกวัด: √(กก. ÷ BMI) × 100 · ค่าผิดปกติ = null */
export function heightFromBmi(weightKg: number | null | undefined, bmi: number | null | undefined): number | null {
  if (!weightKg || !bmi || weightKg <= 0 || bmi <= 0) return null;
  const h = Math.round(Math.sqrt(weightKg / bmi) * 100);
  return h >= 50 && h <= 250 ? h : null;
}

/** BMI (ทศนิยม 1 ตำแหน่ง) จากน้ำหนักและส่วนสูงที่กรอก */
export function bmiFrom(weightKg: number | null | undefined, heightCm: number | null | undefined): number | null {
  if (!weightKg || !heightCm || weightKg <= 0 || heightCm <= 0) return null;
  const b = weightKg / (heightCm / 100) ** 2;
  return b >= 5 && b <= 100 ? Math.round(b * 10) / 10 : null;
}

/**
 * ระดับของค่า 4 ระดับ ใช้เหมือนกันทุกที่ (ความดัน น้ำตาล ผลแล็บ แผงแชท หน้าสมุดเจ้าหน้าที่)
 * vhi = สูงมาก (แดง พื้นทึบ) · hi = สูง/ผิดปกติ (ส้ม) · ok = ปกติ (เขียว) · lo = ต่ำ (ฟ้า)
 */
export type AnyLevel = VitalLevel | "abn";
export const levelTone = (l: AnyLevel): "vhi" | "hi" | "ok" | "lo" => (l === "veryHigh" ? "vhi" : l === "high" || l === "abn" ? "hi" : l === "low" ? "lo" : "ok");
export const levelArrow = (l: AnyLevel) => (l === "veryHigh" ? "↑↑" : l === "high" ? "↑" : l === "low" ? "↓" : "");
/** ลำดับความรุนแรงไว้เลือกค่าที่แย่ที่สุด */
export const levelRank = (l: AnyLevel) => (l === "veryHigh" ? 4 : l === "high" ? 3 : l === "abn" ? 2 : l === "low" ? 2 : 0);
/** ป้ายสั้นในชิป + คำแนะนำแยก ("สูงมาก ควรพบแพทย์" → ["สูงมาก", "ควรพบแพทย์"]) ไม่ให้ชิปยาวจนล้นแถว */
export const splitLevelLabel = (label: string): [string, string] => {
  const m = label.match(/^(.*?)\s+(ควร.+)$/);
  return m ? [m[1], m[2]] : [label, ""];
};
