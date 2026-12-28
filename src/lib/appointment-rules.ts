import { joinUrlFor } from "./telemed-rules";
import { dmy, dmyCE } from "./date-format";
import { clock, timeRange } from "./time-format";
import type { ChannelType } from "./types";

/**
 * ระบบนัดครั้งต่อไป: กติกาที่ไม่แตะฐานข้อมูล ใช้ได้ทั้ง server และหน้าเว็บ
 * ข้อความนัดสร้างจากเทมเพลตด้วยโค้ด ไม่ผ่าน AI และไม่ส่งข้อมูลนัดเข้า prompt
 */

export type TimeMode = "slot" | "exact";
export type AppointmentStatus = "scheduled" | "confirmed" | "reschedule_requested" | "cancelled" | "attended" | "no_show";
export const OPEN_STATUSES: AppointmentStatus[] = ["scheduled", "confirmed", "reschedule_requested"];

export interface Appointment {
  id: string;
  hn: string | null;
  patient_name: string;
  phone: string | null;
  conversation_id: string | null;
  booking_id?: string | null;
  name_from_his?: boolean;
  /** เวลาลงทะเบียน visit ใน iService วันนัด (HH:MM) — ระบบขีดว่ามาแล้วอัตโนมัติ */
  arrived_time?: string | null;
  appoint_date: string;
  /** slot = มาได้ในช่วง (ตรวจตามลำดับคิว), exact = เวลาตรง */
  time_mode: TimeMode;
  slot_id: string | null;
  time_start: string;
  time_end: string | null;
  purpose_id: string | null;
  purpose_text: string | null;
  /** การปฏิบัติตัว ส่งในข้อความนัดเสมอ */
  instructions: string | null;
  provider: string | null;
  note: string | null;
  status: AppointmentStatus;
  link_code: string;
  confirm_sent_at: string | null;
  reminder_sent_at: string | null;
  reminder_attempted_at?: string | null;
  last_send_error: string | null;
  called_at: string | null;
  called_by: string | null;
  cancel_reason?: string | null;
  cancel_reason_code?: CancelReason | null;
  series_id?: string | null;
  series_seq?: number | null;
  series_label?: string | null;
  series_from?: SeriesFrom | null;
  series_offset_value?: number | null;
  series_offset_unit?: DateUnit | null;
  /** เข็มที่ฉีดแล้ว (ไม่ใช่นัด) */
  series_done?: boolean;
  cancelled_by?: string | null;
  cancelled_at?: string | null;
  created_at?: string;
  /** นัดปรึกษาออนไลน์: รหัสนัดใน telemed + ลิงก์เข้าห้อง */
  telemed_id?: string | null;
  join_url?: string | null;
}

/** เข็มในชุดที่ฉีดแล้ว: ลงย้อนหลังตอนทำนัด (series_done) หรือคนไข้มาตามนัดแล้ว */
export const doseGiven = (a: Pick<Appointment, "series_done" | "status">) => !!a.series_done || a.status === "attended";

/** เหตุผลยกเลิก: ลงนัดผิดไม่ส่งข้อความแจ้งคนไข้ */
export type CancelReason = "patient" | "doctor" | "mistake" | "other";
export const CANCEL_REASON_LABEL: Record<CancelReason, string> = {
  patient: "คนไข้ขอยกเลิก",
  doctor: "แพทย์ยกเลิก",
  mistake: "ลงนัดผิด",
  other: "อื่นๆ",
};
export const notifiesOnCancel = (reason: CancelReason) => reason !== "mistake";

/** กู้คืนนัดที่ยกเลิกได้ภายในวันเดียวกัน (เวลาไทย) */
export const canRestore = (a: { status: string; cancelled_at?: string | null; telemed_id?: string | null }, now = Date.now()) =>
  // นัดออนไลน์: ช่องเวลาของแพทย์ถูกปล่อยแล้ว ต้องทำนัดใหม่
  !a.telemed_id && a.status === "cancelled" && !!a.cancelled_at && bangkokToday(Date.parse(a.cancelled_at)) === bangkokToday(now);

/** แก้ไข/ยกเลิกได้เฉพาะนัดที่ยังเปิดอยู่ มาแล้ว/ไม่มา/ยกเลิก ดูได้อย่างเดียว */
export const isEditable = (a: { status: string }) => a.status === "scheduled" || a.status === "confirmed" || a.status === "reschedule_requested";

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  scheduled: "นัดแล้ว",
  confirmed: "ยืนยันแล้ว",
  reschedule_requested: "ขอเลื่อน",
  cancelled: "ยกเลิก",
  attended: "มาตามนัด",
  no_show: "ไม่มาตามนัด",
};
/** ป้ายสถานะของนัด */
export const statusText = (a: { status: AppointmentStatus }) => STATUS_LABEL[a.status];

// ---------------------------------------------------------------------------
// ตั้งค่า
// ---------------------------------------------------------------------------
export interface AppointmentSettings {
  reminder_time: string;
  send_purpose_in_message: boolean;
  /** ส่งข้อความนัดทันทีเมื่อลงนัด (LINE push) ปิด = ส่งแค่เตือนก่อนวันนัด ยกเว้นมี reply token */
  send_on_create: boolean;
  template_th: string;
  template_en: string;
  clinic_phone: string;
  /** เบอร์มือถือคลินิก (ว่าง = ไม่แสดง) */
  clinic_mobile: string;
  clinic_address: string;
  /** ใบนัด English */
  clinic_name_en: string;
  clinic_address_en: string;
  line_oa_id: string;
  /** เป้าอัตรามาตามนัด (%) แผงสรุปหน้านัดหมาย */
  attendance_target: number;
}

export const TEMPLATE_VARIABLES = ["{name}", "{date}", "{time}", "{clinic}", "{phone}", "{mobile}"];

/** ข้อความแนะนำ: บรรทัดติดต่อมีเบอร์คลินิกและเบอร์มือถือต่อกัน (มือถือว่าง ส่วน ", {mobile}" หายเอง) */
export const SUGGESTED_TEMPLATE_TH = "เรียน คุณ{name}\nนัดหมายครั้งต่อไปที่ {clinic}\n{date}\n{time}\nสอบถามโทร {phone}, {mobile}";
export const SUGGESTED_TEMPLATE_EN = "Dear {name},\nYour next appointment at {clinic}\n{date}\n{time}\nQuestions? Call {phone}, {mobile}";

export const DEFAULT_APPOINTMENT_SETTINGS: AppointmentSettings = {
  reminder_time: "10:00",
  attendance_target: 85,
  send_purpose_in_message: false,
  send_on_create: true,
  template_th: SUGGESTED_TEMPLATE_TH,
  template_en: SUGGESTED_TEMPLATE_EN,
  clinic_phone: "02-000-4586",
  clinic_mobile: "",
  clinic_address: "",
  clinic_name_en: "HappiWell Medical Clinic",
  clinic_address_en: "",
  line_oa_id: "@p49clinic",
};

export function normalizeAppointmentSettings(value: unknown): AppointmentSettings {
  const v = (value ?? {}) as Partial<Record<keyof AppointmentSettings, unknown>>;
  const text = (x: unknown, fallback: string, max = 2000) => (typeof x === "string" && x.trim() ? x.slice(0, max) : fallback);
  const time = typeof v.reminder_time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.reminder_time) ? v.reminder_time : DEFAULT_APPOINTMENT_SETTINGS.reminder_time;
  return {
    reminder_time: time,
    send_purpose_in_message: v.send_purpose_in_message === true,
    send_on_create: v.send_on_create !== false,
    template_th: text(v.template_th, DEFAULT_APPOINTMENT_SETTINGS.template_th),
    template_en: text(v.template_en, DEFAULT_APPOINTMENT_SETTINGS.template_en),
    clinic_phone: text(v.clinic_phone, DEFAULT_APPOINTMENT_SETTINGS.clinic_phone, 50),
    clinic_mobile: typeof v.clinic_mobile === "string" ? v.clinic_mobile.trim().slice(0, 50) : "",
    clinic_address: typeof v.clinic_address === "string" ? v.clinic_address.slice(0, 300) : "",
    clinic_name_en: text(v.clinic_name_en, DEFAULT_APPOINTMENT_SETTINGS.clinic_name_en, 120),
    clinic_address_en: typeof v.clinic_address_en === "string" ? v.clinic_address_en.slice(0, 300) : "",
    line_oa_id: text(v.line_oa_id, DEFAULT_APPOINTMENT_SETTINGS.line_oa_id, 50).trim(),
    attendance_target: typeof v.attendance_target === "number" && v.attendance_target >= 50 && v.attendance_target <= 100 ? Math.round(v.attendance_target) : DEFAULT_APPOINTMENT_SETTINGS.attendance_target,
  };
}

// ---------------------------------------------------------------------------
// วันเวลา (เวลาไทย)
// ---------------------------------------------------------------------------
export const TZ = "Asia/Bangkok";
const WEEKDAY_TH = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const MONTH_TH = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MONTH_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAY_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const noon = (date: string) => Date.parse(`${date}T12:00:00Z`);
export const addDays = (date: string, days: number) => new Date(noon(date) + days * 86_400_000).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(noon(date)).getUTCDay();

/** วันเดียวกันของเดือนถัดไป ถ้าไม่มีวันนั้น (31 → 30) ใช้วันสุดท้ายของเดือน */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1, 12));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export const bangkokToday = (now = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));

export function bangkokClock(now = Date.now()): string {
  const s = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(now));
  return s.replace(/^24/, "00");
}

/** "วันจันทร์ที่ 16 พฤศจิกายน 2569" */
export const thaiFullDate = (date: string) =>
  `วัน${WEEKDAY_TH[weekday(date)]}ที่ ${Number(date.slice(8, 10))} ${MONTH_TH[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(0, 4)) + 543}`;
/** "จ. 16 พ.ย. 69" สำหรับตารางและปุ่ม */
export const thaiShortDate = (date: string) =>
  `${WEEKDAY_TH[weekday(date)]} ${dmy(date)}`;
/** "พุธ 23/12/69" (ไม่ใช้ชื่อเดือนย่อ) */
export const thaiMediumDate = (date: string) => `${WEEKDAY_TH[weekday(date)]} ${dmy(date)}`;
export const englishDate = (date: string) =>
  `${WEEKDAY_EN[weekday(date)]}, ${Number(date.slice(8, 10))} ${MONTH_EN[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
/** "08:00" ตัวคั่น ":" ทั้งระบบ (ชื่อเดิมคงไว้ ใช้หลายที่) */
export const thaiClock = (time: string) => clock(time);

export function parseDate(value: unknown): string | null {
  const m = typeof value === "string" ? value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  if (!m) return null;
  const year = Number(m[1]) > 2400 ? Number(m[1]) - 543 : Number(m[1]);
  const date = `${year}-${m[2]}-${m[3]}`;
  return !Number.isNaN(noon(date)) && new Date(noon(date)).toISOString().slice(0, 10) === date ? date : null;
}

export function parseTime(value: unknown): string | null {
  const m = typeof value === "string" ? value.trim().match(/^(\d{1,2})[:.](\d{2})/) : null;
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

/** ปุ่มลัดเลือกวันในฟอร์มนัด */
export function quickDates(today: string): { label: string; date: string }[] {
  return [
    { label: "+1 สัปดาห์", date: addDays(today, 7) },
    { label: "+2 สัปดาห์", date: addDays(today, 14) },
    { label: "+1 เดือน", date: addMonths(today, 1) },
    { label: "+3 เดือน", date: addMonths(today, 3) },
  ];
}

// ---------------------------------------------------------------------------
// นัดเป็นชุด (series)
// ---------------------------------------------------------------------------
export type SeriesFrom = "first" | "previous";
export const defaultSeriesLabel = (seq: number) => `เข็ม ${seq}`;

export interface SeriesTemplateItem { label: string; offset_value: number; offset_unit: DateUnit; from: SeriesFrom }
/**
 * items ของ template จากฐานข้อมูล → รายการเข็มที่ใช้ได้
 * กันข้อมูลเสีย: สมาชิกที่เป็นข้อความ JSON (migration 071 รอบแรกใส่แบบนี้) แปลงกลับเป็น object · อ่านไม่ได้ = ตัดทิ้ง
 */
export function templateItems(raw: unknown): SeriesTemplateItem[] {
  let list: unknown = raw;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch { return []; } }
  if (!Array.isArray(list)) return [];
  const out: SeriesTemplateItem[] = [];
  list.forEach((v, i) => {
    let o: unknown = v;
    if (typeof o === "string") { try { o = JSON.parse(o); } catch { return; } }
    if (!o || typeof o !== "object" || Array.isArray(o)) return;
    const it = o as Record<string, unknown>;
    const unit = it.offset_unit === "week" || it.offset_unit === "month" ? it.offset_unit : "day";
    const value = Math.max(0, Math.floor(Number(it.offset_value) || 0));
    out.push({
      label: typeof it.label === "string" && it.label.trim() ? it.label : defaultSeriesLabel(i + 1),
      offset_value: value, offset_unit: unit, from: it.from === "previous" ? "previous" : "first",
    });
  });
  return out;
}

/** preset ที่มี default_days: หาร 30 ลงตัวใส่ช่องเดือน ไม่งั้นใส่ช่องวัน */
export const offsetFromDays = (days: number): { value: number; unit: DateUnit } =>
  days % 30 === 0 ? { value: days / 30, unit: "month" } : { value: days, unit: "day" };

/**
 * template ชุดเข็ม (รายการแรก = เข็ม 1 วันอ้างอิง offset 0) วันนี้ฉีดเข็ม N:
 * ข้ามเข็ม ≤ N เข็มที่เหลือ from=first นับจากวันฉีดเข็ม 1, from=previous เข็ม N+1 นับจากวันนี้ เข็มถัดไปนับจากเข็มก่อนหน้า
 */
export function planFromTemplate(
  items: { label: string; offset_value: number; offset_unit: DateUnit; from: SeriesFrom }[],
  doseToday: number, today: string, firstDoseDate: string | null,
): { dose: number; label: string; date: string; from: SeriesFrom; value: number; unit: DateUnit }[] {
  const firstBase = firstDoseDate || today;
  const out: { dose: number; label: string; date: string; from: SeriesFrom; value: number; unit: DateUnit }[] = [];
  items.forEach((it, i) => {
    const dose = i + 1;
    if (dose <= doseToday) return;
    const base = it.from === "first" ? firstBase : (out.at(-1)?.date ?? today);
    const date = relativeDate(base, it.offset_value, it.offset_unit) ?? base;
    out.push({ dose, label: it.label || defaultSeriesLabel(dose), date, from: it.from, value: it.offset_value, unit: it.offset_unit });
  });
  return out;
}

export interface SeriesItemRule { seq: number; date: string; from: SeriesFrom | null; value: number | null; unit: DateUnit | null }

/**
 * แก้วันของนัด seq = editedSeq แล้วนัดถัดไปที่นับจาก "นัดก่อนหน้า" เลื่อนตามเป็นทอดๆ
 * ถ้าแก้นัดแรก นัดที่นับจาก "นัดแรก" เลื่อนตามด้วย นัดที่ไม่ได้นับจากนัดที่เลื่อนคงเดิม
 */
export function shiftFollowing(items: SeriesItemRule[], editedSeq: number, newDate: string): { seq: number; date: string }[] {
  const sorted = [...items].sort((a, b) => a.seq - b.seq);
  const date = new Map(sorted.map((i) => [i.seq, i.date]));
  const moved = new Set<number>([editedSeq]);
  date.set(editedSeq, newDate);
  const out: { seq: number; date: string }[] = [];
  const first = sorted[0]?.seq;
  for (const i of sorted) {
    if (i.seq <= editedSeq || !i.from || i.value == null || !i.unit) continue;
    const anchor = i.from === "first" ? first : sorted[sorted.findIndex((x) => x.seq === i.seq) - 1]?.seq;
    if (anchor === undefined || !moved.has(anchor)) continue;
    const d = relativeDate(date.get(anchor) as string, i.value, i.unit);
    if (!d || d === i.date) continue;
    date.set(i.seq, d);
    moved.add(i.seq);
    out.push({ seq: i.seq, date: d });
  }
  return out;
}

/** ตัวเลข + หน่วย เช่น 10 วัน 6 สัปดาห์ นับจากวันนี้ */
export type DateUnit = "day" | "week" | "month";
export function relativeDate(today: string, amount: number, unit: DateUnit): string | null {
  const n = Math.floor(amount);
  if (!Number.isFinite(n) || n < 0 || n > 3650) return null;
  return unit === "month" ? addMonths(today, n) : addDays(today, unit === "week" ? n * 7 : n);
}

/** จำนวนวันจาก a ถึง b (b ก่อน a ได้ค่าติดลบ) */
export const daysBetween = (a: string, b: string) => Math.round((noon(b) - noon(a)) / 86_400_000);

/**
 * วันที่เลือกจากปฏิทิน → ตัวเลข + หน่วยที่คำนวณกลับได้วันเดิมเป๊ะ
 * หาร 7 ลงตัว (≥ 7) เป็นสัปดาห์ ไม่งั้นเป็นวัน — ไม่ใช้เดือน เพราะเดือนยาวไม่เท่ากัน วันจะไม่ตรง
 */
export const offsetForExactDays = (days: number): { value: number; unit: DateUnit } =>
  days >= 7 && days % 7 === 0 ? { value: days / 7, unit: "week" } : { value: days, unit: "day" };

/** วันย้อนหลังจากวันฐาน เช่น ฉีดมาแล้ว 3 สัปดาห์ */
export function pastDate(base: string, amount: number, unit: DateUnit): string | null {
  const n = Math.floor(amount);
  if (!Number.isFinite(n) || n < 0 || n > 3650) return null;
  return unit === "month" ? addMonths(base, -n) : addDays(base, -(unit === "week" ? n * 7 : n));
}

// ---------------------------------------------------------------------------
// เวลาเปิดคลินิก
// ---------------------------------------------------------------------------
export interface ClinicSlot { slot_id: string; label: string; start: string; end: string }
export interface ClinicSchedule {
  /** 0 = อาทิตย์ ไม่มีช่วง = ปิดทั้งวัน */
  hours: Record<number, ClinicSlot[]>;
  /** วันหยุดพิเศษ YYYY-MM-DD → เหตุผล */
  closures: Record<string, string>;
}

/** ค่าเริ่มต้นเหมือน seed ใน migration 039 */
export const DEFAULT_CLINIC_HOURS: ClinicSchedule["hours"] = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [
  { slot_id: "morning", label: "ช่วงเช้า", start: "08:00", end: "12:00" },
  ...(d >= 1 && d <= 5 ? [{ slot_id: "afternoon", label: "ช่วงบ่าย", start: "13:00", end: "18:00" }] : []),
]]));
export const DEFAULT_SLOT_ID = "morning";

export const weekdayOf = (date: string) => weekday(date);

/** ช่วงเวลาที่เปิดของวันนั้น วันหยุดพิเศษหรือวันปิดคืน [] */
export function slotsForDate(date: string, s: ClinicSchedule): ClinicSlot[] {
  if (s.closures[date] !== undefined) return [];
  return [...(s.hours[weekday(date)] ?? [])].sort((a, b) => a.start.localeCompare(b.start));
}

export const isClosedDate = (date: string, s: ClinicSchedule) => slotsForDate(date, s).length === 0;

/** ช่วง "ทั้งวัน": ตั้งแต่ช่วงแรกเริ่มถึงช่วงสุดท้ายจบของวันนั้น (ไม่ได้อยู่ใน clinic_hours) */
export const ALL_DAY_SLOT_ID = "allday";
export const ALL_DAY_LABEL = "ทั้งวัน";

/** ช่วงที่นัดได้ของวันนั้น = ช่วงของคลินิก + ทั้งวัน (วันที่มีช่วงเปิดอย่างน้อย 1 ช่วง) */
export function withAllDay(slots: ClinicSlot[]): ClinicSlot[] {
  if (!slots.length || slots.some((s) => s.slot_id === ALL_DAY_SLOT_ID)) return slots;
  const sorted = [...slots].sort((a, b) => a.start.localeCompare(b.start));
  const end = sorted.reduce((m, s) => (s.end > m ? s.end : m), sorted[0].end);
  return [...sorted, { slot_id: ALL_DAY_SLOT_ID, label: ALL_DAY_LABEL, start: sorted[0].start, end }];
}
export const bookableSlotsForDate = (date: string, s: ClinicSchedule) => withAllDay(slotsForDate(date, s));

/** วันเปิดถัดไปหลังวันนี้ (ไม่รวมวันที่ส่งมา) ภายใน 1 ปี */
export function nextOpenDate(date: string, s: ClinicSchedule): string | null {
  for (let i = 1; i <= 366; i++) {
    const d = addDays(date, i);
    if (!isClosedDate(d, s)) return d;
  }
  return null;
}

/** เวลาตรงอยู่ในช่วงเปิดไหม เวลาพักกลางวันระหว่างช่วงถือว่านอกเวลา */
export function isWithinOpenHours(date: string, time: string, s: ClinicSchedule): boolean {
  const t = time.slice(0, 5);
  return slotsForDate(date, s).some((slot) => t >= slot.start.slice(0, 5) && t < slot.end.slice(0, 5));
}

const range = (a: string, b: string, _th: boolean) => timeRange(a, b);

/** วลีเวลาในข้อความและใบนัด */
export function timePhrase(a: { time_mode: TimeMode; time_start: string; time_end: string | null }, lang: "th" | "en" = "th"): string {
  const th = lang === "th";
  if (a.time_mode === "slot" && a.time_end) {
    return th ? `เวลา ${range(a.time_start, a.time_end, true)} น. (ตรวจตามลำดับคิว)`
      : `Time ${range(a.time_start, a.time_end, false)} (Seen in queue order)`;
  }
  return th ? `เวลา ${thaiClock(a.time_start)} น.` : `Time ${clock(a.time_start)}`;
}

/** เวลาแบบสั้นในตาราง: "08:00–12:00" หรือ "09:30" */
export const timeShort = (a: { time_mode: TimeMode; time_start: string; time_end: string | null }) =>
  a.time_mode === "slot" && a.time_end ? range(a.time_start, a.time_end, true) : thaiClock(a.time_start);

export const DEFAULT_TIME_SLOTS = ["09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00", "17:00"];

/** เวลาที่ใช้บ่อยที่สุดก่อน แล้วเติมด้วยเวลามาตรฐานจนครบ เรียงตามเวลา */
export function commonTimes(used: string[], limit = 8): string[] {
  const count = new Map<string, number>();
  for (const t of used) {
    const p = parseTime(t);
    if (p) count.set(p, (count.get(p) ?? 0) + 1);
  }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, limit);
  for (const t of DEFAULT_TIME_SLOTS) if (top.length < limit && !top.includes(t)) top.push(t);
  return top.sort();
}

/** เหตุผลนัดที่เคยพิมพ์ เรียงตามความถี่ ใช้เป็น autocomplete */
export function frequentTexts(values: (string | null)[], limit = 30): string[] {
  const count = new Map<string, number>();
  for (const v of values) {
    const t = v?.trim();
    if (t) count.set(t, (count.get(t) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, limit);
}

// ---------------------------------------------------------------------------
// รหัสผูกแชท
// ---------------------------------------------------------------------------
/** ไม่มี I O 0 1 เพราะอ่านผิดง่ายเมื่อพิมพ์จากใบนัด */
export const LINK_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateLinkCode(random: (n: number) => Uint8Array = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))): string {
  // 256 หาร 32 ลงตัว ทุกตัวอักษรจึงมีโอกาสเท่ากัน
  return [...random(6)].map((b) => LINK_CODE_ALPHABET[b % LINK_CODE_ALPHABET.length]).join("");
}

/**
 * "ยืนยันนัด #ABC234" จาก QR บนใบนัด หรือคนไข้พิมพ์เอง
 * รับ "text=" ข้างหน้าด้วย เผื่อแอปบางรุ่นเติม key ของลิงก์มาในข้อความ
 */
export function parseLinkCode(text: string): string | null {
  const t = text.trim().replace(/^text=/i, "");
  const m = t.match(/(?:ยืนยันนัด|ยืนยันการนัด|confirm(?:\s+appointment)?)\s*#\s*([A-Za-z0-9]{6})(?![A-Za-z0-9])/i)
    ?? t.match(/^#\s*([A-Za-z0-9]{6})$/);
  return m ? m[1].toUpperCase() : null;
}

/** QR บนใบนัด: เปิด LINE แล้วพิมพ์ข้อความรหัสให้ ลิงก์แบบ oaMessage ของ LINE ใส่ข้อความหลัง ? โดยตรง */
export function lineOaMessageUrl(lineOaId: string, linkCode: string): string {
  const id = lineOaId.trim().startsWith("@") ? lineOaId.trim() : `@${lineOaId.trim()}`;
  return `https://line.me/R/oaMessage/${encodeURIComponent(id)}/?${encodeURIComponent(`ยืนยันนัด #${linkCode}`)}`;
}

// ---------------------------------------------------------------------------
// ปุ่มในข้อความ
// ---------------------------------------------------------------------------
export type PostbackAction = "confirm" | "reschedule";
export const TEST_APPOINTMENT_ID = "test";

export const postbackData = (action: PostbackAction, appointmentId: string) => `appt:${action}:${appointmentId}`;

/** ปุ่มเลือกวันเวลาใหม่หลังกดขอเลื่อน: rday = เลือกวัน · rslot = เลือกช่วงเวลา · rcall = ให้เจ้าหน้าที่โทร */
export type RescheduleChoice =
  | { step: "day"; appointmentId: string; date: string }
  | { step: "slot"; appointmentId: string; date: string; slotId: string }
  | { step: "call"; appointmentId: string };
const dateOf = (ymd: string) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
export const rescheduleData = {
  day: (id: string, date: string) => `appt:rday:${id}:${date.replace(/-/g, "")}`,
  slot: (id: string, date: string, slotId: string) => `appt:rslot:${id}:${date.replace(/-/g, "")}:${slotId}`,
  call: (id: string) => `appt:rcall:${id}`,
};
export function parseRescheduleChoice(data: unknown): RescheduleChoice | null {
  if (typeof data !== "string") return null;
  const id = "([0-9a-f-]{36})";
  let m = data.match(new RegExp(`^appt:rday:${id}:(\\d{8})$`, "i"));
  if (m && parseDate(dateOf(m[2]))) return { step: "day", appointmentId: m[1].toLowerCase(), date: dateOf(m[2]) };
  m = data.match(new RegExp(`^appt:rslot:${id}:(\\d{8}):([\\w-]{1,40})$`, "i"));
  if (m && parseDate(dateOf(m[2]))) return { step: "slot", appointmentId: m[1].toLowerCase(), date: dateOf(m[2]), slotId: m[3] };
  m = data.match(new RegExp(`^appt:rcall:${id}$`, "i"));
  return m ? { step: "call", appointmentId: m[1].toLowerCase() } : null;
}
/** ข้อมูลปุ่มทุกแบบของระบบนัด (ใช้คัด event ใน webhook) */
export const isAppointmentPostbackData = (data: unknown) => !!parseAppointmentPostback(data) || !!parseRescheduleChoice(data);

/**
 * วันเปิดถัดไปให้คนไข้เลือก (ไม่รวมวันนี้และวันนัดเดิม) · LINE/Facebook ปุ่มด่วนได้ไม่เกิน 13 ปุ่ม: วัน 12 + ให้เจ้าหน้าที่โทร 1
 */
export function rescheduleDays(today: string, currentDate: string, s: ClinicSchedule, max = 12): string[] {
  const out: string[] = [];
  for (let i = 1; i <= 60 && out.length < max; i++) {
    const d = addDays(today, i);
    if (d !== currentDate && !isClosedDate(d, s)) out.push(d);
  }
  return out;
}

const DOW_SHORT_TH = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
/** ชื่อปุ่มวัน (≤ 20 ตัวอักษร): "พ. 19 พ.ย." / ตามภาษาของลูกค้า */
export function dayButtonLabel(date: string, lang: Lang, pack?: Pick<LanguagePack, "locale"> | null): string {
  if (lang === "th") return `${DOW_SHORT_TH[weekday(date)]} ${dmy(date)}`.slice(0, 20);
  try {
    const wd = new Intl.DateTimeFormat(pack?.locale ?? "en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
    return `${wd} ${dmyCE(date)}`.slice(0, 20);
  } catch { return date; }
}
export const slotButtonLabel = (slot: ClinicSlot) => range(slot.start, slot.end, true).slice(0, 20);

export function parseAppointmentPostback(data: unknown): { action: PostbackAction; appointmentId: string } | null {
  const m = typeof data === "string" ? data.match(/^appt:(confirm|reschedule):([0-9a-f-]{36}|test)$/i) : null;
  return m ? { action: m[1].toLowerCase() as PostbackAction, appointmentId: m[2].toLowerCase() } : null;
}

// ---------------------------------------------------------------------------
// เลือกช่องทาง
// ---------------------------------------------------------------------------
export const META_WINDOW_MS = 24 * 60 * 60 * 1000;

export type DeliveryFailure = "no_chat" | "outside_24h" | "web" | "archived" | "unsupported" | "unfollowed" | "quota";
export type Delivery = { ok: true; via: "line" | "facebook" | "instagram" } | { ok: false; reason: DeliveryFailure };

export const DELIVERY_FAILURE_TEXT: Record<DeliveryFailure, string> = {
  no_chat: "ยังไม่มีแชท — ให้คนไข้สแกน QR บนใบนัด",
  outside_24h: "ส่งไม่ได้-ต้องโทร: Facebook/Instagram ส่งได้เฉพาะภายใน 24 ชม. หลังคนไข้ทักล่าสุด",
  web: "ส่งไม่ได้-ต้องโทร: แชทหน้าเว็บส่งข้อความหาคนไข้ไม่ได้",
  archived: "ส่งไม่ได้-ต้องโทร: แชทนำเข้าจาก LINE OA ยังส่งข้อความไม่ได้",
  unsupported: "ส่งไม่ได้-ต้องโทร: ช่องทางนี้ยังไม่รองรับ",
  unfollowed: "ส่งไม่ได้-ต้องโทร: คนไข้เลิกติดตาม/บล็อก LINE OA",
  quota: "ส่งไม่ได้-ต้องโทร: โควตา LINE หมด",
};

/** ไม่ได้ส่งทันที (ไม่ใช่ความผิดพลาด ไม่เข้ารายการต้องโทร ยังมีเตือนก่อนวันนัด) */
export type DeliverySkip = "quota_low" | "send_on_create_off";
export const DELIVERY_SKIP_TEXT: Record<DeliverySkip, string> = {
  quota_low: "ยังไม่ส่ง: โควตา LINE เหลือน้อย เก็บไว้ส่งเตือนก่อนวันนัด",
  send_on_create_off: "ยังไม่ส่ง: ปิด \"ส่งข้อความทันทีเมื่อลงนัด\" จะส่งเตือนก่อนวันนัด",
};

/**
 * LINE ส่ง push ได้ทุกเวลา
 * Facebook/Instagram ส่งได้เฉพาะภายใน 24 ชม. หลังคนไข้ทักล่าสุด ข้อความนัดไม่ใช่การตอบของเจ้าหน้าที่ จึงห้ามใช้ message tag
 */
export function chooseDelivery(input: {
  channelType: ChannelType | null;
  lastInboundAt: string | Date | null;
  archived?: boolean;
  /** LINE: คนไข้เลิกติดตามหรือบล็อก OA */
  unfollowed?: boolean;
  now?: number;
}): Delivery {
  if (!input.channelType) return { ok: false, reason: "no_chat" };
  if (input.archived) return { ok: false, reason: "archived" };
  if (input.channelType === "line") return input.unfollowed ? { ok: false, reason: "unfollowed" } : { ok: true, via: "line" };
  if (input.channelType === "facebook" || input.channelType === "instagram") {
    const last = input.lastInboundAt ? new Date(input.lastInboundAt).getTime() : NaN;
    const age = (input.now ?? Date.now()) - last;
    return Number.isFinite(age) && age >= 0 && age <= META_WINDOW_MS
      ? { ok: true, via: input.channelType }
      : { ok: false, reason: "outside_24h" };
  }
  if (input.channelType === "web") return { ok: false, reason: "web" };
  return { ok: false, reason: "unsupported" };
}

// ---------------------------------------------------------------------------
// ข้อความ
// ---------------------------------------------------------------------------
export type MessageKind = "new" | "changed" | "reminder" | "cancelled" | "linked" | "test" | "join" | "ready";
export type Lang = "th" | "en";

/** แชทภาษาไทย (หรือไม่รู้ภาษา) ใช้ฉบับไทย ภาษาอื่นทุกภาษาใช้ฉบับอังกฤษเป็นต้นแบบ แล้วแปลเป็นภาษาของลูกค้า (pack) */
export const pickLanguage = (contactLanguage: string | null | undefined): Lang =>
  !contactLanguage || contactLanguage === "th" ? "th" : "en";

/**
 * วลีของข้อความนัดฉบับอังกฤษ (ต้นแบบสำหรับแปลเป็นภาษาอื่น) · {x} = ค่าที่ระบบเติมเอง ห้ามแปล
 * แปลครั้งเดียวต่อภาษาเมื่อมีลูกค้าภาษาใหม่ แล้วเก็บไว้ใช้ซ้ำ (appointment_translations)
 */
export const EN_PHRASES = {
  "header.new": "📅 Your next appointment",
  "header.changed": "🔄 Appointment rescheduled",
  "header.reminder": "⏰ Appointment reminder: tomorrow",
  "header.cancelled": "❌ Appointment cancelled",
  "header.linked": "✅ You will get appointment reminders here",
  "header.test": "🧪 Test appointment message",
  "header.join": "🎥 Your online consultation starts soon",
  "header.ready": "👩‍⚕️ The doctor is ready to see you",
  "online.note": "Video consultation. No need to come to the clinic",
  "online.link": "Join here: {url}",
  "online.time": "Appointment time {clock}",
  "button.join": "Join the call",
  "header.newFor": "📅 Appointment: {purpose}",
  "header.changedFor": "🔄 Rescheduled: {purpose}",
  "header.reminderFor": "⏰ Tomorrow: {purpose}",
  "label.date": "Date",
  "label.time": "Time",
  "label.reason": "Purpose",
  "label.before": "Before visit",
  "label.beforeLong": "Before your visit",
  "label.was": "Was",
  "label.new": "New",
  "label.tel": "Tel",
  "label.series": "Your appointments",
  "label.cancelledList": "Cancelled appointments:",
  "for": "Appointment for {for}",
  "previous": "Previously: {date} ({time})",
  "dose": "Dose {seq} of {total}",
  "doseCustom": "{label} ({seq} of {total})",
  "seriesGiven": "✓ {label}: given {date}",
  "seriesItem": "• {label}: {date} ({time})",
  "time.slot": "Time {range} (Seen in queue order)",
  "time.exact": "Time {clock}",
  "cancelBody": "Your appointment on {date} ({time}) at {clinic} has been cancelled.\nTo book again, call {phones}",
  "button.confirm": "Confirm",
  "button.reschedule": "Reschedule",
  "reply.confirmed": "Thank you for confirming your appointment 🙏 See you soon.",
  "reply.reschedule": "We received your reschedule request. Our staff will contact you to set a new date.",
  "reply.closed": "This appointment was cancelled or has passed. Our staff can help you book a new one.",
  "reply.notFound": "We could not find this appointment code. Please check the code on your card or wait for our staff.",
  "reply.test": "Test button received.",
  "reply.alreadyLinked": "This account is already linked to this appointment. You will get a reminder before the visit.",
  "reply.pickDay": "Please choose a new date for your appointment 👇",
  "reply.pickTime": "Choose a time on {date} 👇",
  "reply.requested": "We received your request to move your appointment to {date}, {time}. Our staff will confirm and send you the new appointment shortly.",
  "reply.callMe": "Our staff will contact you to set a new date.",
  "button.callMe": "Ask staff to call",
  "reply.slotGone": "That time is no longer available. Please choose again 👇",
  // การ์ดแจ้งผลแล็บทาง LINE (lab-results-rules) · ปุ่ม ≤ 20 ตัวอักษร (ตัดเองถ้าคำแปลยาวเกิน)
  "lab.ready": "Your lab results are ready",
  "lab.updated": "Your lab results were updated",
  "lab.viewHint": "Tap \"View results\" to open your results (only this LINE account can open them)",
  "lab.updatedHint": "The laboratory corrected your results. Please view the latest version",
  "lab.held": "Your results are ready. Please see the doctor",
  "lab.heldHint": "The doctor will explain your results at the clinic. Please choose a date to see the doctor",
  "lab.linkHint": "Open the link to view your results (only this LINE account can open it)",
  "lab.view": "View results",
  "lab.mine": "All my lab results",
  "lab.mineLink": "All my lab results: {url}",
  "lab.appt": "Results appointment",
  "lab.apptLine": "Results appointment: {when}",
  "lab.noAppt": "No results appointment yet",
  "lab.noApptHint": "Tap \"Choose a date\" below and the clinic will confirm your appointment",
  "lab.choose": "Choose a date",
  "lab.altChoose": "You can choose a results appointment date",
  // ผลเบื้องต้นในการ์ด (ไม่รวมผลตรวจโรคติดเชื้อ)
  "lab.sumWatch": "{n} values need attention",
  "lab.sumRest": "Other values are within normal range ({n})",
  "lab.sumMore": "and {n} more",
  "lab.sumAllOk": "✓ All values are within normal range ({n})",
  "lab.lvHigh": "high",
  "lab.lvVeryHigh": "very high",
  "lab.lvLow": "low",
  "lab.lvAbn": "abnormal",
  "lab.viewHintBook": "Tap \"View results\" to open them in your health book (only this LINE account can open them)",
} as const;
export type PhraseKey = keyof typeof EN_PHRASES;
export type Phrases = Record<PhraseKey, string>;

/** ชุดภาษาของลูกค้าที่ไม่ใช่ไทย: วลี + template ที่แปลแล้ว + locale วันที่ + ข้อความที่เจ้าหน้าที่พิมพ์ (แปลแล้ว) */
export interface LanguagePack {
  lang: string;
  phrases: Phrases;
  template: string;
  /** ไม่ใส่ = วันที่แบบอังกฤษเดิม (englishDate) */
  locale?: string;
  texts?: { purpose_text?: string; instructions?: string };
}

const fill = (text: string, vars: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));

/** วลีฉบับต่างประเทศ (อังกฤษหรือภาษาที่แปลแล้ว) */
export const phrase = (pack: Pick<LanguagePack, "phrases"> | null | undefined, key: PhraseKey, vars?: Record<string, string | number>) =>
  fill(pack?.phrases[key] ?? EN_PHRASES[key], vars);

/** วันที่ตามภาษาของลูกค้า (ไม่ใช้ AI) */
export function localDate(date: string, pack?: Pick<LanguagePack, "locale"> | null): string {
  if (pack?.locale) {
    try {
      return new Intl.DateTimeFormat(pack.locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
        .format(new Date(`${date}T00:00:00Z`));
    } catch { /* locale ไม่รู้จัก ใช้อังกฤษ */ }
  }
  return englishDate(date);
}

const HEADER: Record<Lang, Record<MessageKind, string>> = {
  th: {
    new: "📅 นัดหมายครั้งต่อไป",
    changed: "🔄 เปลี่ยนวันนัดใหม่",
    reminder: "⏰ เตือนนัดพรุ่งนี้",
    cancelled: "❌ ยกเลิกนัด",
    linked: "✅ รับข้อความเตือนนัดทางแชทนี้แล้ว",
    test: "🧪 ทดสอบข้อความนัด",
    join: "🎥 ใกล้ถึงเวลาปรึกษาแพทย์ออนไลน์แล้วค่ะ",
    ready: "👩‍⚕️ แพทย์พร้อมแล้วค่ะ เข้าห้องได้เลย",
  },
  en: {
    new: "📅 Your next appointment",
    changed: "🔄 Appointment rescheduled",
    reminder: "⏰ Appointment reminder: tomorrow",
    cancelled: "❌ Appointment cancelled",
    linked: "✅ You will get appointment reminders here",
    test: "🧪 Test appointment message",
    join: EN_PHRASES["header.join"],
    ready: EN_PHRASES["header.ready"],
  },
};

export const REPLY_TEXT: Record<Lang, { confirmed: string; reschedule: string; closed: string; notFound: string; test: string; alreadyLinked: string; pickDay: string; pickTime: string; requested: string; callMe: string; slotGone: string }> = {
  th: {
    pickDay: "เลือกวันที่สะดวกมาได้เลยค่ะ 👇",
    pickTime: "เลือกเวลาของ{date} ค่ะ 👇",
    requested: "รับคำขอเลื่อนนัดเป็น{date} {time} แล้วค่ะ เจ้าหน้าที่จะยืนยันและส่งนัดใหม่ให้อีกครั้งค่ะ",
    callMe: "รับเรื่องแล้วค่ะ เจ้าหน้าที่จะติดต่อกลับเพื่อนัดวันใหม่ค่ะ",
    slotGone: "ช่วงเวลานี้เลือกไม่ได้แล้วค่ะ รบกวนเลือกใหม่ค่ะ 👇",
    confirmed: "ขอบคุณที่ยืนยันนัดค่ะ 🙏 แล้วพบกันนะคะ",
    reschedule: "รับเรื่องขอเลื่อนนัดแล้วค่ะ เจ้าหน้าที่จะติดต่อกลับเพื่อนัดวันใหม่ค่ะ",
    closed: "นัดนี้ถูกยกเลิกหรือผ่านไปแล้วค่ะ หากต้องการนัดใหม่ เจ้าหน้าที่จะช่วยดูให้ค่ะ",
    notFound: "ไม่พบรหัสนัดนี้ค่ะ รบกวนตรวจรหัสบนใบนัดอีกครั้ง หรือรอเจ้าหน้าที่ตอบกลับค่ะ",
    test: "ได้รับการกดปุ่มทดสอบแล้วค่ะ",
    alreadyLinked: "บัญชีนี้ผูกกับนัดนี้ไว้แล้วค่ะ จะได้รับข้อความเตือนก่อนวันนัดตามปกติ",
  },
  en: {
    confirmed: "Thank you for confirming your appointment 🙏 See you soon.",
    reschedule: "We received your reschedule request. Our staff will contact you to set a new date.",
    closed: "This appointment was cancelled or has passed. Our staff can help you book a new one.",
    notFound: "We could not find this appointment code. Please check the code on your card or wait for our staff.",
    test: "Test button received.",
    alreadyLinked: "This account is already linked to this appointment. You will get a reminder before the visit.",
    pickDay: EN_PHRASES["reply.pickDay"],
    pickTime: EN_PHRASES["reply.pickTime"],
    requested: EN_PHRASES["reply.requested"],
    callMe: EN_PHRASES["reply.callMe"],
    slotGone: EN_PHRASES["reply.slotGone"],
  },
};

/** ข้อความตอบหลังกดปุ่ม/ส่งรหัส ตามภาษาของลูกค้า */
export const replyFor = (lang: Lang, pack: LanguagePack | null | undefined, key: keyof (typeof REPLY_TEXT)["th"], vars?: Record<string, string>) =>
  lang === "th" ? fill(REPLY_TEXT.th[key], vars) : phrase(pack, `reply.${key}` as PhraseKey, vars);
export const callMeLabel = (lang: Lang, pack?: LanguagePack | null) => (lang === "th" ? "ให้เจ้าหน้าที่โทร" : phrase(pack, "button.callMe").slice(0, 20));

const BUTTON_LABEL: Record<Lang, Record<PostbackAction, string>> = {
  th: { confirm: "ยืนยันนัด", reschedule: "ขอเลื่อนนัด" },
  en: { confirm: "Confirm", reschedule: "Reschedule" },
};

export interface MessageInput {
  kind: MessageKind;
  lang: Lang;
  appointment: Pick<Appointment, "id" | "patient_name" | "appoint_date" | "time_mode" | "time_start" | "time_end" | "purpose_text" | "instructions"> & Pick<Appointment, "join_url">;
  settings: AppointmentSettings;
  clinicName: string;
  /** send_purpose_in_message และแชทไม่ใช่แชทลับ */
  includePurpose: boolean;
  /** เปลี่ยนนัด: วันเวลาเดิม */
  previous?: { appoint_date: string; time_mode: TimeMode; time_start: string; time_end: string | null };
  /** นัดเป็นชุด: ทุกนัดในชุด (การ์ดตอนลงนัด/เปลี่ยน/ยกเลิก) */
  series?: { label: string; appoint_date: string; time_mode: TimeMode; time_start: string; time_end: string | null; done?: boolean }[];
  /** เตือนนัดในชุด: เข็ม X จาก M */
  seriesPosition?: { label: string; seq: number; total: number };
  /** บัญชีที่ผูกหลาย HN: ระบุชื่อคนที่นัด ("นัดของ ...") */
  forPatient?: string;
  /** lang = "en": ภาษาของลูกค้า (ไม่ใส่ = อังกฤษ) */
  pack?: LanguagePack | null;
}

const fx = (input: MessageInput, key: PhraseKey, vars?: Record<string, string | number>) => phrase(input.pack, key, vars);
const fDate = (input: MessageInput, date: string) => localDate(date, input.pack);
/**
 * หัวข้อความ: มีเหตุผลนัด (และตั้งค่าให้ส่ง) → บอกเลยว่านัดมาทำอะไร "📅 นัดฟังผลแล็บ" แทน "นัดหมายครั้งต่อไป"
 * แล้วไม่ต้องมีบรรทัดเรื่องซ้ำ ข้อความสั้นลง
 */
const PURPOSE_HEADER_KINDS: MessageKind[] = ["new", "changed", "reminder"];
const purposeInHeader = (input: MessageInput) => input.includePurpose && PURPOSE_HEADER_KINDS.includes(input.kind) && !!purposeOf(input);
/** "ฟังผลแล็บ" → "นัดฟังผลแล็บ" · "นัดเจาะเลือด" คงเดิม */
export const withNad = (purpose: string) => (/^นัด/.test(purpose.trim()) ? purpose.trim() : `นัด${purpose.trim()}`);
function headerText(input: MessageInput): string {
  if (purposeInHeader(input)) {
    const purpose = purposeOf(input);
    if (input.lang === "en") return fx(input, `header.${input.kind}For` as PhraseKey, { purpose });
    const nad = withNad(purpose);
    return input.kind === "new" ? `📅 ${nad}` : input.kind === "reminder" ? `⏰ พรุ่งนี้มี${nad}` : `🔄 เปลี่ยนวัน${nad}`;
  }
  return input.lang === "en" ? fx(input, `header.${input.kind}` as PhraseKey) : HEADER.th[input.kind];
}
const buttonLabel = (input: MessageInput, action: PostbackAction) =>
  (input.lang === "en" ? fx(input, action === "confirm" ? "button.confirm" : "button.reschedule") : BUTTON_LABEL.th[action]);
/** ข้อความที่เจ้าหน้าที่พิมพ์ ใช้คำแปลถ้ามี */
const purposeOf = (input: MessageInput) => (input.lang === "en" && input.pack?.texts?.purpose_text) || input.appointment.purpose_text?.trim() || "";
const instructionsOf = (input: MessageInput) => (input.lang === "en" && input.pack?.texts?.instructions) || input.appointment.instructions?.trim() || "";

const forPatientText = (input: MessageInput) =>
  input.forPatient?.trim() ? (input.lang === "en" ? fx(input, "for", { for: input.forPatient.trim() }) : `นัดของ ${input.forPatient.trim()}`) : "";

function seriesLines(input: MessageInput): string[] {
  if (!input.series?.length) return [];
  return input.series.map((s) => {
    if (s.done) return input.lang === "en" ? fx(input, "seriesGiven", { label: s.label, date: fDate(input, s.appoint_date) }) : `✓ ${s.label}: ฉีดแล้ว ${thaiMediumDate(s.appoint_date)}`;
    return input.lang === "en"
      ? fx(input, "seriesItem", { label: s.label, date: fDate(input, s.appoint_date), time: timeShort(s) })
      : `• ${s.label}: ${thaiMediumDate(s.appoint_date)} (${timeShort(s)} น.)`;
  });
}

function positionText(input: MessageInput): string {
  const p = input.seriesPosition;
  if (!p) return "";
  const standard = p.label === defaultSeriesLabel(p.seq);
  if (input.lang === "en") return standard ? fx(input, "dose", { seq: p.seq, total: p.total }) : fx(input, "doseCustom", { label: p.label, seq: p.seq, total: p.total });
  return standard ? `เข็ม ${p.seq} จาก ${p.total}` : `${p.label} (${p.seq} จาก ${p.total})`;
}

function previousText(input: MessageInput): string {
  const p = input.previous;
  if (!p || input.kind !== "changed") return "";
  return input.lang === "en"
    ? fx(input, "previous", { date: fDate(input, p.appoint_date), time: timeShort(p) })
    : `จากเดิม ${thaiFullDate(p.appoint_date)} (${timeShort(p)} น.)`;
}

/** ค่าวันเวลาเดิมบนการ์ด (แถว "เดิม") */
function previousValue(input: MessageInput): string {
  const p = input.previous;
  if (!p || input.kind !== "changed") return "";
  return input.lang === "en" ? `${fDate(input, p.appoint_date)} (${timeShort(p)})` : `${thaiFullDate(p.appoint_date)} (${timeShort(p)} น.)`;
}

function timeText(input: MessageInput): string {
  const a = input.appointment;
  if (input.lang === "th") return timePhrase(a, "th");
  return a.time_mode === "slot" && a.time_end
    ? fx(input, "time.slot", { range: timeShort(a) })
    : fx(input, "time.exact", { clock: thaiClock(a.time_start) });
}

/**
 * แทนตัวแปรใน template บรรทัดที่มี {mobile} แต่ไม่ได้ตั้งเบอร์มือถือ ตัดทั้งบรรทัด
 * ตั้งเบอร์มือถือแล้วแต่ template ไม่มี {mobile}: ต่อเบอร์มือถือหลัง {phone} ในบรรทัดเดียวกัน ("โทร 02-..., 088-...")
 * ถ้า template ไม่มี {phone} เลย ต่อท้ายเป็นบรรทัด "โทร ..." แยก
 */
export function fillVariables(template: string, values: Record<string, string>): string {
  const mobile = values.mobile?.trim() ?? "";
  let t = template;
  if (!mobile) {
    // ไม่มีเบอร์มือถือ: ตัดเฉพาะส่วน " · มือถือ {mobile}" ในบรรทัดเดียวกับเบอร์คลินิก แล้วตัดบรรทัดที่เหลือแต่ {mobile}
    t = t.replace(/[ \t]*[·•,/|][ \t]*(?:โทร\/)?(?:มือถือ|Mobile|mobile)?[ \t]*\{mobile\}/g, "");
    t = t.split("\n").filter((line) => !line.includes("{mobile}")).join("\n");
  }
  else if (!t.includes("{mobile}")) t = t.includes("{phone}") ? t.replace("{phone}", "{phone}, {mobile}") : `${t}\n${values.mobileLabel ?? "โทร"} {mobile}`;
  if (!values.phone?.trim()) {
    // ไม่มีเบอร์คลินิก: "โทร {phone} · มือถือ {mobile}" → "โทร {mobile}" แล้วตัดบรรทัดที่เหลือแต่ {phone}
    t = t.replace(/\{phone\}[ \t]*[·•,/|][ \t]*(?:มือถือ|Mobile|mobile)?[ \t]*/g, "");
    t = t.split("\n").filter((line) => !line.includes("{phone}")).join("\n");
  }
  return t.replace(/\{(name|date|time|clinic|phone|mobile)\}/g, (all, key: string) => values[key] ?? all);
}

function variables(input: MessageInput): Record<string, string> {
  const a = input.appointment;
  return {
    // "คุณ{name}" → ตัดคำนำหน้า กันขึ้น "คุณน.ส. ..."
    name: a.patient_name.trim().replace(NAME_TITLES, "").trim() || a.patient_name,
    date: input.lang === "en" ? fDate(input, a.appoint_date) : thaiFullDate(a.appoint_date),
    time: timeText(input),
    clinic: input.clinicName,
    phone: input.settings.clinic_phone,
    mobile: input.settings.clinic_mobile ?? "",
    mobileLabel: input.lang === "en" ? fx(input, "label.tel") : "โทร",
  };
}

export const hasButtons = (kind: MessageKind) => kind !== "cancelled" && !roomKind(kind);
/** ข้อความสั้นเรียกเข้าห้องออนไลน์ (ก่อนถึงเวลา / แพทย์เปิดห้อง) */
const roomKind = (kind: MessageKind) => kind === "join" || kind === "ready";
/** ลิงก์เข้าห้องของนัดออนไลน์ ตามภาษาของแชท · นัดที่คลินิกหรือยกเลิกแล้ว = ว่าง */
const roomUrl = (input: MessageInput) => (input.appointment.join_url && input.kind !== "cancelled" ? joinUrlFor(input.appointment.join_url, input.lang) : "");
const joinLabel = (input: MessageInput) => (input.lang === "en" ? fx(input, "button.join") : "เข้าห้องปรึกษา").slice(0, 20);
const onlineNote = (input: MessageInput) => (input.lang === "en" ? fx(input, "online.note") : "ปรึกษาทางวิดีโอคอล ไม่ต้องมาที่คลินิก");
const cancelledKind = (kind: MessageKind) => kind === "cancelled";

/** ข้อความเต็ม ใช้ส่ง Facebook/Instagram เป็น altText ของ LINE และบันทึกในแชท */
export function appointmentText(input: MessageInput): string {
  const v = variables(input);
  const forWho = forPatientText(input);
  const header = `${headerText(input)}${forWho ? `\n${forWho}` : ""}`;
  const url = roomUrl(input);
  const linkLine = url ? (input.lang === "en" ? fx(input, "online.link", { url }) : `เข้าห้อง: ${url}`) : "";
  if (roomKind(input.kind)) {
    const clock = thaiClock(input.appointment.time_start);
    return [header, input.lang === "en" ? fx(input, "online.time", { clock }) : `เวลานัด ${clock} น.`, linkLine].filter(Boolean).join("\n");
  }
  if (input.kind === "cancelled") {
    const body = input.lang === "en"
      ? fx(input, "cancelBody", { date: v.date, time: timeShort(input.appointment), clinic: v.clinic, phones: [v.phone, v.mobile].filter(Boolean).join(", ") })
      : `นัด${v.date} (${timeShort(input.appointment)} น.) ที่ ${v.clinic} ถูกยกเลิกแล้วค่ะ\nหากต้องการนัดใหม่ โทร ${[v.phone, v.mobile].filter(Boolean).join(", ")}`;
    const cancelledLines = seriesLines(input);
    const list = cancelledLines.length ? `\n${input.lang === "en" ? fx(input, "label.cancelledList") : "นัดที่ยกเลิก:"}\n${cancelledLines.join("\n")}` : "";
    return `${header}\n${body}${list}`;
  }
  const purpose = input.includePurpose && purposeOf(input) && !purposeInHeader(input)
    ? `\n${input.lang === "en" ? fx(input, "label.reason") : "เรื่อง"}: ${purposeOf(input)}` : "";
  // การปฏิบัติตัวส่งเสมอ ไม่ขึ้นกับ send_purpose_in_message
  const instructions = instructionsOf(input)
    ? `\n${input.lang === "en" ? fx(input, "label.beforeLong") : "การปฏิบัติตัว"}: ${instructionsOf(input)}` : "";
  const previous = previousText(input);
  const position = positionText(input);
  const lines = seriesLines(input);
  const series = lines.length ? `\n${input.lang === "en" ? `${fx(input, "label.series")}:` : "ตารางนัดทั้งชุด:"}\n${lines.join("\n")}` : "";
  const template = input.lang === "en" ? input.pack?.template || input.settings.template_en : input.settings.template_th;
  return `${header}${position ? ` · ${position}` : ""}${previous ? `\n${previous}` : ""}\n${fillVariables(template, v)}${purpose}${instructions}${series}${url ? `\n${onlineNote(input)}\n${linkLine}` : ""}`;
}

type Json = Record<string, unknown>;

const row = (label: string, value: string, bold = false): Json => ({
  type: "box", layout: "baseline", spacing: "sm",
  contents: [
    { type: "text", text: label, size: "sm", color: "#8a8f9c", flex: 2 },
    { type: "text", text: value, size: "sm", wrap: true, flex: 5, ...(bold ? { weight: "bold" } : {}) },
  ],
});

/** LINE Flex: วันไทย พ.ศ. เวลา ชื่อคลินิก ที่อยู่ โทร และปุ่มยืนยัน/ขอเลื่อน */
export function appointmentFlex(input: MessageInput): Json {
  const url = roomUrl(input);
  const joinButton = (): Json => ({ type: "button", style: "primary", height: "sm", color: "#0f766e", action: { type: "uri", label: joinLabel(input), uri: url } });
  if (roomKind(input.kind)) {
    const clock = thaiClock(input.appointment.time_start);
    return {
      type: "flex", altText: appointmentText(input).slice(0, 400),
      contents: {
        type: "bubble", size: "kilo",
        body: {
          type: "box", layout: "vertical", spacing: "sm", contents: [
            { type: "text", text: headerText(input), weight: "bold", size: "md", color: "#1f2a44", wrap: true },
            ...(forPatientText(input) ? [{ type: "text", text: forPatientText(input), size: "sm", color: "#1f2a44", wrap: true }] : []),
            { type: "text", text: input.lang === "en" ? fx(input, "online.time", { clock }) : `เวลานัด ${clock} น.`, size: "sm", color: "#555b66" },
          ],
        },
        ...(url ? { footer: { type: "box", layout: "vertical", contents: [joinButton()] } } : {}),
      },
    };
  }
  const v = variables(input);
  const th = input.lang === "th";
  const a = input.appointment;
  const purpose = input.includePurpose && purposeOf(input) && !purposeInHeader(input) ? purposeOf(input) : null;
  const instructions = !cancelledKind(input.kind) && instructionsOf(input) ? instructionsOf(input) : null;
  const cancelled = input.kind === "cancelled";
  const body: Json[] = [
    { type: "text", text: headerText(input), weight: "bold", size: "md", color: cancelled ? "#c0392b" : "#1f2a44", wrap: true },
    ...(positionText(input) ? [{ type: "text", text: positionText(input), size: "sm", weight: "bold", color: "#4a63e0" }] : []),
    forPatientText(input)
      ? { type: "text", text: forPatientText(input), size: "sm", weight: "bold", color: "#1f2a44", wrap: true }
      : { type: "text", text: th ? `คุณ${v.name}` : a.patient_name, size: "sm", color: "#555b66", wrap: true },
    { type: "separator", margin: "md" },
    {
      type: "box", layout: "vertical", margin: "md", spacing: "sm",
      contents: [
        ...(previousValue(input) ? [row(th ? "เดิม" : fx(input, "label.was"), previousValue(input))] : []),
        row(th ? (input.previous ? "ใหม่" : "วันที่") : fx(input, input.previous ? "label.new" : "label.date"), v.date, true),
        row(th ? "เวลา" : fx(input, "label.time"), v.time, true),
        ...(purpose ? [row(th ? "เรื่อง" : fx(input, "label.reason"), purpose)] : []),
        ...(instructions ? [row(th ? "ปฏิบัติตัว" : fx(input, "label.before"), instructions, true)] : []),
      ],
    },
    ...(seriesLines(input).length ? [
      { type: "separator", margin: "md" },
      {
        type: "box", layout: "vertical", margin: "md", spacing: "xs",
        contents: [
          { type: "text", text: th ? "ตารางนัดทั้งชุด" : fx(input, "label.series"), size: "sm", weight: "bold" },
          ...seriesLines(input).map((l) => ({ type: "text", text: l, size: "xs", wrap: true })),
        ],
      },
    ] : []),
    { type: "separator", margin: "md" },
    {
      type: "box", layout: "vertical", margin: "md", spacing: "xs",
      contents: [
        { type: "text", text: v.clinic, size: "sm", weight: "bold", wrap: true },
        ...(url ? [{ type: "text", text: onlineNote(input), size: "xs", color: "#0f766e", wrap: true }] : input.settings.clinic_address ? [{ type: "text", text: input.settings.clinic_address, size: "xs", color: "#8a8f9c", wrap: true }] : []),
        ...([v.phone, v.mobile].some(Boolean) ? [{ type: "text", text: `${th ? "โทร" : fx(input, "label.tel")} ${[v.phone, v.mobile].filter(Boolean).join(", ")}`, size: "xs", color: "#8a8f9c", wrap: true }] : []),
      ],
    },
  ];
  const bubble: Json = { type: "bubble", size: "kilo", body: { type: "box", layout: "vertical", contents: body } };
  if (hasButtons(input.kind)) {
    const button = (action: PostbackAction, style: "primary" | "secondary"): Json => ({
      type: "button", style, height: "sm", ...(style === "primary" ? { color: "#4a63e0" } : {}),
      action: { type: "postback", label: buttonLabel(input, action).slice(0, 20), data: postbackData(action, a.id), displayText: buttonLabel(input, action) },
    });
    // นัดออนไลน์: เข้าห้องเป็นปุ่มหลัก · เลื่อนเองไม่ได้ (ช่องเวลาของแพทย์จองไว้ที่ telemed)
    bubble.footer = url
      ? { type: "box", layout: "vertical", spacing: "sm", contents: [joinButton(), button("confirm", "secondary")] }
      : { type: "box", layout: "horizontal", spacing: "sm", contents: [button("confirm", "primary"), button("reschedule", "secondary")] };
  }
  return { type: "flex", altText: appointmentText(input).slice(0, 400), contents: bubble };
}

/**
 * Facebook: button template (ข้อความไม่เกิน 640 ตัวอักษร)
 * Instagram ไม่รองรับ button template จึงใช้ quick reply ซึ่งได้ payload กลับมาเหมือนกัน
 */
export function metaAppointmentMessage(kind: "facebook" | "instagram", input: MessageInput): Json {
  const text = appointmentText(input);
  const url = roomUrl(input);
  if (!hasButtons(input.kind)) {
    return url && kind === "facebook"
      ? { attachment: { type: "template", payload: { template_type: "button", text: [...text].slice(0, 640).join(""), buttons: [{ type: "web_url", title: joinLabel(input), url }] } } }
      : { text: [...text].slice(0, 1000).join("") };
  }
  const id = input.appointment.id;
  const actions: PostbackAction[] = url ? ["confirm"] : ["confirm", "reschedule"];
  // Facebook/Instagram จำกัดชื่อปุ่ม 20 ตัวอักษร (ภาษาที่แปลแล้วอาจยาวกว่า)
  const labels = { confirm: buttonLabel(input, "confirm").slice(0, 20), reschedule: buttonLabel(input, "reschedule").slice(0, 20) };
  if (kind === "facebook") {
    return {
      attachment: {
        type: "template",
        payload: {
          template_type: "button",
          text: [...text].slice(0, 640).join(""),
          buttons: [...(url ? [{ type: "web_url", title: joinLabel(input), url }] : []), ...actions.map((a) => ({ type: "postback", title: labels[a], payload: postbackData(a, id) }))],
        },
      },
    };
  }
  return {
    text: [...text].slice(0, 900).join(""),
    quick_replies: actions.map((a) => ({ content_type: "text", title: labels[a], payload: postbackData(a, id) })),
  };
}

// ---------------------------------------------------------------------------
// เตือนก่อนวันนัด
// ---------------------------------------------------------------------------
/**
 * send = ถึงเวลาเตือน, skip = คนไข้เพิ่งได้ข้อความนัดวันนี้ ไม่ต้องเตือนซ้ำ, null = ยังไม่ถึงหรือไม่ต้องเตือน
 * เตือนวันก่อนนัดเมื่อถึง reminder_time เฉพาะนัดที่ยังไม่ยืนยันเลื่อน และยังไม่เคยลองส่ง
 */
export function reminderDecision(a: Pick<Appointment, "status" | "appoint_date" | "reminder_sent_at" | "reminder_attempted_at" | "confirm_sent_at">,
  settings: Pick<AppointmentSettings, "reminder_time">, now = Date.now()): "send" | "skip" | null {
  if (a.status !== "scheduled" && a.status !== "confirmed") return null;
  if (a.reminder_sent_at || a.reminder_attempted_at) return null;
  const today = bangkokToday(now);
  if (a.appoint_date !== addDays(today, 1)) return null;
  if (bangkokClock(now) < settings.reminder_time) return null;
  if (a.confirm_sent_at && bangkokToday(Date.parse(a.confirm_sent_at)) === today) return "skip";
  return "send";
}

// ---------------------------------------------------------------------------
// สถานะในหน้านัดหมาย
// ---------------------------------------------------------------------------
export type DeliveryState = "reschedule" | "confirmed" | "failed" | "no_chat" | "sent" | "pending" | "closed";

export const DELIVERY_LABEL: Record<DeliveryState, string> = {
  reschedule: "ขอเลื่อน",
  confirmed: "ยืนยัน",
  failed: "ส่งไม่ได้-ต้องโทร",
  no_chat: "ไม่มีแชท-ต้องโทร",
  sent: "ส่งแล้ว",
  pending: "ยังไม่ส่ง",
  closed: "",
};

export function deliveryState(a: Pick<Appointment, "status" | "conversation_id" | "last_send_error" | "confirm_sent_at" | "reminder_sent_at">): DeliveryState {
  if (a.status === "reschedule_requested") return "reschedule";
  if (a.status === "confirmed") return "confirmed";
  if (a.status !== "scheduled") return "closed";
  if (!a.conversation_id) return "no_chat";
  if (a.last_send_error) return "failed";
  if (a.confirm_sent_at || a.reminder_sent_at) return "sent";
  return "pending";
}

/** ต้องโทร: นัดวันนี้หรือพรุ่งนี้ที่ส่งข้อความไม่ได้และยังไม่ได้โทร ขอเลื่อน: ทุกนัดที่ขอเลื่อนและยังไม่ได้โทร */
type QueueRow = Pick<Appointment, "status" | "conversation_id" | "last_send_error" | "confirm_sent_at" | "reminder_sent_at" | "appoint_date" | "called_at">;
export type CallQueueKind = "call" | "reschedule";
/** คิวในหน้านัดหมาย: ต้องโทร / ขอเลื่อน / ขาดนัดที่ยังไม่ได้โทร (จากแผงสรุป) */
export type ListQueue = CallQueueKind | "noshow";
/** นัดนี้อยู่คิวไหน: ต้องโทร (ส่งไม่ได้/ไม่มีแชท ภายในวันนี้-พรุ่งนี้) · ขอเลื่อน · ไม่อยู่ในคิว (ใช้ทั้งตัวเลขและตอนกดดูรายการ) */
export function callQueueKind(a: QueueRow, now = Date.now()): CallQueueKind | null {
  if (a.called_at) return null;
  const state = deliveryState(a);
  if (state === "reschedule") return "reschedule";
  const today = bangkokToday(now);
  if ((state === "failed" || state === "no_chat") && a.appoint_date >= today && a.appoint_date <= addDays(today, 1)) return "call";
  return null;
}
export function callQueue(rows: QueueRow[], now = Date.now()) {
  let mustCall = 0, reschedule = 0;
  for (const a of rows) {
    const k = callQueueKind(a, now);
    if (k === "reschedule") reschedule++;
    else if (k === "call") mustCall++;
  }
  return { mustCall, reschedule, total: mustCall + reschedule };
}

// ---------------------------------------------------------------------------
// คนไข้ใหม่ (นัดจากแชท ยังไม่มี HN) มาตรวจแล้ว: จับคู่ HN อัตโนมัติเมื่อชื่อตรง 100%
// ---------------------------------------------------------------------------
const NAME_TITLES = /^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|เด็กชาย|เด็กหญิง|mr\.?|mrs\.?|ms\.?|miss)\s*/i;
/** ชื่อสำหรับเทียบ: ตัดคำนำหน้า เว้นวรรค จุด ตัวพิมพ์เล็ก (ตรงกับ normalizeName ของ mark-attendance) */
export const normalizePersonName = (name: string) => name.trim().replace(NAME_TITLES, "").replace(/[\s.]+/g, "").toLowerCase();
const phoneDigits = (p: string) => p.replace(/\D/g, "").slice(-9);

export interface AutoMatchAppt { id: string; patient_name: string; phone: string | null }
export interface AutoMatchVisit { hn: string; patient_name: string | null }
export interface AutoMatch { appointmentId: string; hn: string; hisName: string }

/**
 * จับคู่อัตโนมัติเฉพาะกรณีไม่กำกวม:
 * - ชื่อ (หลังตัดคำนำหน้า/เว้นวรรค) ตรงกันทุกตัวอักษร ยาวอย่างน้อย 4 ตัว
 * - visit วันนั้นที่ชื่อนี้มี HN เดียว · ไม่ใช่ HN ที่มีนัดวันนั้นอยู่แล้ว · นัดไม่มี HN ชื่อนี้มีนัดเดียว
 * - ถ้ารู้เบอร์ทั้งสองฝั่งแล้วไม่ตรงกัน → ไม่จับคู่ (ให้แอดมินตัดสินตอน 21:00)
 */
export function pickExactNameMatches(
  appts: AutoMatchAppt[], visits: AutoMatchVisit[], knownHns: Set<string>, hisPhones: Map<string, string>,
): AutoMatch[] {
  const norm = (hn: string) => hn.trim().replace(/^0+/, "");
  const known = new Set([...knownHns].map(norm));
  const apptsByName = new Map<string, AutoMatchAppt[]>();
  for (const a of appts) {
    const k = normalizePersonName(a.patient_name);
    apptsByName.set(k, [...(apptsByName.get(k) ?? []), a]);
  }
  const out: AutoMatch[] = [];
  for (const [name, list] of apptsByName) {
    if (name.length < 4 || list.length !== 1) continue;
    const a = list[0];
    const hits = visits.filter((v) => v.patient_name && normalizePersonName(v.patient_name) === name && !known.has(norm(v.hn)));
    const hns = [...new Set(hits.map((v) => norm(v.hn)))];
    if (hns.length !== 1) continue;
    const hit = hits[0];
    const hisPhone = hisPhones.get(norm(hit.hn));
    if (a.phone && hisPhone && phoneDigits(a.phone) && phoneDigits(hisPhone) && phoneDigits(a.phone) !== phoneDigits(hisPhone)) continue;
    out.push({ appointmentId: a.id, hn: hit.hn.trim(), hisName: hit.patient_name!.trim() });
  }
  return out;
}

// ---------------------------------------------------------------------------
// การปฏิบัติตัวของเหตุผลนัดที่พิมพ์เอง / มาจากคำขอจอง
// ---------------------------------------------------------------------------
/**
 * เหตุผลนัดที่ไม่ได้กดเลือกจากปุ่ม (คำขอจองจากเว็บ, นัดที่ AI รับไว้, พิมพ์เอง) → การปฏิบัติตัวของ preset ที่ชื่ออยู่ในข้อความนั้น
 * เช่น "แพ็กเกจตรวจสุขภาพ ชุดใหญ่ (ผู้ชาย) + EKG" ใช้ของ preset "ตรวจสุขภาพ" · ตรงหลายตัวใช้ชื่อที่ยาวสุด
 */
export function instructionsForPurpose(text: string, presets: { name: string; reminder_extra_text: string | null }[]): string {
  const norm = (v: string) => v.toLowerCase().replace(/\s+/g, "");
  const purpose = norm(text);
  if (!purpose) return "";
  const best = presets
    .filter((p) => norm(p.name).length >= 3 && !!p.reminder_extra_text?.trim() && purpose.includes(norm(p.name)))
    .sort((a, b) => norm(b.name).length - norm(a.name).length)[0];
  return best?.reminder_extra_text?.trim() ?? "";
}

/**
 * คนไข้วันนี้ในหน้าทำนัด: คนละ 1 แถว · iService ส่ง visit เดียวกันซ้ำได้ หรือคนเดียวเปิดหลาย visit ในวันเดียว
 * รายการเรียงใหม่ก่อนอยู่แล้ว → เก็บแถวแรก (ล่าสุด) ถ้าแถวนั้นยังไม่มีชื่อหมอ ใช้ชื่อหมอจากแถวที่มี · HN มีเลข 0 นำหน้าหรือไม่ ถือเป็นคนเดียวกัน
 */
export function onePerPatient<T extends { hn: string; doctor: string }>(visits: T[]): T[] {
  const out = new Map<string, T>();
  for (const v of visits) {
    const k = v.hn.trim().replace(/^0+/, ""), had = out.get(k);
    if (!had) out.set(k, v);
    else if (!had.doctor.trim() && v.doctor.trim()) out.set(k, { ...had, doctor: v.doctor });
  }
  return [...out.values()];
}
