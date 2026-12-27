import { bangkokClock } from "./time-format";

/**
 * กติกาการเชื่อม HappiWell Telemed (ไม่แตะฐานข้อมูล ทดสอบได้)
 * telemed เป็นเจ้าของห้องวิดีโอและช่องเวลาของแพทย์ · DocDesk เป็นเจ้าของข้อความถึงคนไข้
 */
export const TELEMED_PURPOSE = "ปรึกษาแพทย์ออนไลน์";
export const TELEMED_TAG = "ติดตามหลังปรึกษาออนไลน์";
export const TELEMED_FOLLOW_DAYS = 7;
/** เหตุผลยกเลิกที่ DocDesk ส่งไป: เหตุการณ์ที่เด้งกลับมาไม่ต้องทำซ้ำ */
export const CANCEL_PREFIX = "DocDesk:";
/** เตือนพร้อมลิงก์เมื่อเหลือไม่เกินกี่นาที (cron ทุก 15 นาที · นัดเริ่มทุก 15 นาที = ได้ก่อนนัด 15 นาที) */
export const JOIN_REMIND_MINUTES = 20;

export interface TelemedDoctor { id: string; full_name: string; specialty: string | null; schedule: { day_of_week: number; start: string; end: string }[] }
export interface TelemedSlot { time: string; iso: string; available: boolean }

export interface TelemedRxItem {
  icode: string | null; drug_name: string; unit: string | null; quantity: number | null;
  dosage: string | null; frequency: string | null; duration: string | null; instructions: string | null;
}
export interface TelemedAppointment {
  telemed_id: string; status: string; scheduled_at: string; source: string | null;
  docdesk_appointment_id: string | null; doctor_name: string | null; patient_name: string | null;
  phone: string | null; hn: string | null; join_url: string | null; cancelled_reason: string | null;
  rx: TelemedRxItem[] | null;
}
export type TelemedEvent = "upsert" | "cancelled" | "completed" | "room_open" | "rx";
const EVENTS: TelemedEvent[] = ["upsert", "cancelled", "completed", "room_open", "rx"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, max) : null);
/** ลิงก์เข้าห้องต้องเป็น https และอยู่บนเว็บ telemed ที่ตั้งไว้เท่านั้น */
const joinUrl = (v: unknown, base: string) => {
  const s = text(v, 300);
  if (!s) return null;
  try { const u = new URL(s); return u.protocol === "https:" && u.origin === new URL(base).origin ? s : null; } catch { return null; }
};

/** ข้อมูลจาก telemed → ค่าที่ใช้ได้ · รูปแบบผิด = null */
export function parseTelemedAppointment(v: unknown, base: string): TelemedAppointment | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (!isUuid(o.telemed_id) || typeof o.scheduled_at !== "string" || Number.isNaN(Date.parse(o.scheduled_at))) return null;
  const rx = Array.isArray(o.rx) ? o.rx.slice(0, 60).flatMap((x): TelemedRxItem[] => {
    const i = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const drug_name = text(i.drug_name, 200)?.toUpperCase();
    if (!drug_name) return [];
    const q = Number(i.quantity);
    return [{
      drug_name, icode: text(i.icode, 30), unit: text(i.unit, 30), quantity: i.quantity != null && Number.isFinite(q) && q > 0 ? q : null,
      dosage: text(i.dosage, 40), frequency: text(i.frequency, 80), duration: text(i.duration, 40), instructions: text(i.instructions, 300),
    }];
  }) : null;
  return {
    telemed_id: o.telemed_id, status: text(o.status, 20) ?? "", scheduled_at: new Date(o.scheduled_at).toISOString(), source: text(o.source, 20),
    docdesk_appointment_id: isUuid(o.docdesk_appointment_id) ? o.docdesk_appointment_id : null,
    doctor_name: text(o.doctor_name, 120), patient_name: text(o.patient_name, 200), phone: text(o.phone, 30), hn: text(o.hn, 30),
    join_url: joinUrl(o.join_url, base), cancelled_reason: text(o.cancelled_reason, 300), rx,
  };
}
export function parseTelemedEvent(body: unknown, base: string): { event: TelemedEvent; appointment: TelemedAppointment } | null {
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const event = EVENTS.find((e) => e === o.event);
  const appointment = parseTelemedAppointment(o.appointment, base);
  return event && appointment ? { event, appointment } : null;
}

/** เวลานัด (ISO) → วันและเวลาไทยของตารางนัด */
export function whenOf(iso: string): { appoint_date: string; time_start: string } {
  const t = Date.parse(iso);
  return { appoint_date: new Date(t + 7 * 3600_000).toISOString().slice(0, 10), time_start: bangkokClock(t) };
}
export const startsAt = (a: { appoint_date: string; time_start: string }) => Date.parse(`${a.appoint_date}T${a.time_start.slice(0, 5)}:00+07:00`);

/** ถึงเวลาส่งลิงก์ก่อนนัดไหม · เพิ่งได้ข้อความนัดไปไม่ถึง 30 นาที (จองกระชั้น) = ไม่ส่งซ้ำ */
export function joinReminderDue(a: { appoint_date: string; time_start: string; confirm_sent_at: string | null; join_reminder_sent_at?: string | null }, now: number): boolean {
  if (a.join_reminder_sent_at) return false;
  const left = startsAt(a) - now;
  if (left <= 0 || left > JOIN_REMIND_MINUTES * 60_000) return false;
  return !(a.confirm_sent_at && now - Date.parse(a.confirm_sent_at) < 30 * 60_000);
}

/** ลิงก์ตามภาษาของแชท: ไม่ใช่ไทย = หน้าเข้าห้องภาษาอังกฤษ */
export const joinUrlFor = (url: string, lang: "th" | "en") => (lang === "th" ? url : `${url}${url.includes("?") ? "&" : "?"}lang=en`);

export const telemedVn = (telemedId: string) => `TM-${telemedId}`;
export const isTelemedVn = (vn: string | null | undefined) => !!vn?.startsWith("TM-");

/** รหัสยาของรายการที่แพทย์พิมพ์ชื่อเอง (ไม่มีในคลังยา): คงที่ต่อชื่อยา */
export function rxIcode(i: Pick<TelemedRxItem, "icode" | "drug_name">): string {
  if (i.icode && /^[\w-]{1,30}$/.test(i.icode)) return i.icode;
  let h = 5381;
  for (const c of i.drug_name) h = ((h * 33) ^ c.codePointAt(0)!) >>> 0;
  return `TM-${h.toString(36)}`;
}

/** วิธีใช้จากใบสั่งยา telemed → ข้อความแบบเดียวกับที่หมอสั่งใน EHP (rxPlan อ่านต่อ) · คำแนะนำอยู่หลัง " · " */
export function rxUsageText(i: TelemedRxItem): string {
  const [how = "", ...advice] = (i.instructions ?? "").split(" · ").map((s) => s.trim()).filter(Boolean);
  const local = /^(อม|จิบ|หยอด|ป้าย|ทา|พ่น|สูด|เหน็บ|สอด|ฉีด)/.test(how);
  const dose = (i.dosage ?? "").replace(/^1 ครึ่ง\s*/, "1.5 ");
  return [
    [local ? how : "รับประทาน", dose ? `ครั้งละ ${dose}` : "", i.frequency ?? "", local ? "" : how].filter(Boolean).join(" "),
    ...advice,
  ].filter(Boolean).join(" · ");
}
