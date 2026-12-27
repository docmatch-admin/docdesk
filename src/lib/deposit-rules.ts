/** ใบรับเงินมัดจำ (โอนจอง): กติกาที่ไม่แตะฐานข้อมูล ใช้ได้ทั้ง server และหน้าเว็บ */

export type DepositStatus = "open" | "used" | "refunded";
export const DEPOSIT_STATUS_LABEL: Record<DepositStatus, string> = { open: "ค้างอยู่", used: "ใช้แล้ว", refunded: "คืนเงินแล้ว" };

export interface Deposit {
  id: string; receipt_no: string; year_be: number; seq: number;
  conversation_id: string | null; slip_message_id: string | null; appointment_id: string | null; booking_id: string | null;
  hn: string | null; customer_name: string; phone: string | null; service: string | null; appoint_date: string | null;
  amount: number; paid_at: string | null; payer_name: string | null; bank: string | null; slip_ref: string | null; note: string | null;
  status: DepositStatus; used_at: string | null; used_receipt_no: string | null;
  refunded_at: string | null; refund_reason: string | null; refunded_by: string | null;
  issued_by: string | null; public_token: string; created_at: string;
}

/** ปี พ.ศ. ตามเวลาไทย */
export function bangkokYearBe(now = Date.now()): number {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric" }).format(now)) + 543;
}

/** DP69-00001 */
export const depositNo = (yearBe: number, seq: number) => `DP${String(yearBe % 100).padStart(2, "0")}-${String(seq).padStart(5, "0")}`;

const DIGIT = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const PLACE = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];

function readInt(n: number): string {
  if (n === 0) return "";
  if (n >= 1_000_000) return readInt(Math.floor(n / 1_000_000)) + "ล้าน" + readInt(n % 1_000_000);
  const s = String(n);
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i]);
    const pos = s.length - i - 1;
    if (d === 0) continue;
    if (pos === 0 && d === 1 && s.length > 1) out += "เอ็ด";
    else if (pos === 1 && d === 2) out += "ยี่";
    else if (pos === 1 && d === 1) out += "";
    else out += DIGIT[d];
    out += PLACE[pos];
  }
  return out;
}

/** จำนวนเงินเป็นตัวหนังสือ เช่น 1,250.50 → หนึ่งพันสองร้อยห้าสิบบาทห้าสิบสตางค์ */
export function bahtText(amount: number): string {
  const satang = Math.round(amount * 100);
  if (!Number.isFinite(satang) || satang < 0) return "";
  const baht = Math.floor(satang / 100), st = satang % 100;
  if (baht === 0 && st === 0) return "ศูนย์บาทถ้วน";
  return (baht ? readInt(baht) + "บาท" : "") + (st ? readInt(st) + "สตางค์" : "ถ้วน");
}

/** หัวกระดาษเดียวกับใบเสร็จของระบบใบเสร็จ (happiwell-issue-receipt) — แก้ที่หนึ่งต้องแก้อีกที่ */
export const RECEIPT_HEADER = {
  name: "แฮปปี้เวลล์ คลินิกเวชกรรม",
  license: "10101035068",
  addressLine1: "193, 195 ถ.ประชาอุทิศ แขวงบางมด",
  addressLine2: "เขตทุ่งครุ กทม. 10140 โทร. 02-000-4586",
} as const;

export const formatBaht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ค่าที่ AI อ่านจากสลิป (ทุกช่องอาจว่าง เจ้าหน้าที่ต้องตรวจก่อนยืนยัน) */
export interface SlipReading { amount: number | null; paid_at: string | null; payer_name: string | null; bank: string | null; slip_ref: string | null; is_slip: boolean }

/** ทำความสะอาดคำตอบ AI: ยอดต้องเป็นบวก เวลาต้องเป็นวันที่จริง เลขอ้างอิงตัดช่องว่าง */
export function cleanSlipReading(raw: unknown): SlipReading {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const amt = typeof r.amount === "number" ? r.amount : typeof r.amount === "string" ? Number(r.amount.replace(/[,฿\s]/g, "")) : NaN;
  const paid = str(r.paid_at, 40);
  const ref = str(r.slip_ref, 60)?.replace(/\s+/g, "") ?? null;
  return {
    amount: Number.isFinite(amt) && amt > 0 ? Math.round(amt * 100) / 100 : null,
    paid_at: paid && !Number.isNaN(Date.parse(paid)) ? new Date(Date.parse(paid)).toISOString() : null,
    payer_name: str(r.payer_name), bank: str(r.bank, 60), slip_ref: ref || null,
    is_slip: r.is_slip !== false,
  };
}

export interface DepositInput {
  customer_name: string; hn: string | null; phone: string | null; service: string | null; appoint_date: string | null;
  amount: number; paid_at: string | null; payer_name: string | null; bank: string | null; slip_ref: string | null; note: string | null;
}

/** ตรวจฟอร์มออกใบ: คืนข้อความผิดพลาดภาษาไทย หรือ null */
export function depositInputError(b: Partial<DepositInput>): string | null {
  if (!b.customer_name?.trim()) return "กรอกชื่อลูกค้า";
  if (!(typeof b.amount === "number" && Number.isFinite(b.amount) && b.amount > 0)) return "กรอกยอดเงินมัดจำ";
  if (b.amount > 1_000_000) return "ยอดเงินมากผิดปกติ ตรวจอีกครั้ง";
  if (!b.paid_at || Number.isNaN(Date.parse(b.paid_at))) return "กรอกวันเวลาที่โอน";
  if (b.appoint_date && !/^\d{4}-\d{2}-\d{2}$/.test(b.appoint_date)) return "วันนัดไม่ถูกต้อง";
  return null;
}

/** สลิปซ้ำแบบไม่มีเลขอ้างอิง: ยอดเท่ากันและเวลาโอนห่างไม่เกิน 2 นาที */
export function looksSameTransfer(a: { amount: number; paid_at: string | null }, b: { amount: number; paid_at: string | null }): boolean {
  if (!a.paid_at || !b.paid_at || Math.abs(a.amount - b.amount) > 0.001) return false;
  return Math.abs(Date.parse(a.paid_at) - Date.parse(b.paid_at)) <= 2 * 60_000;
}

/** ค้นหามัดจำค้างสำหรับระบบใบเสร็จ: HN ตรงก่อน แล้วเบอร์โทร แล้วชื่อ */
export const normPhone = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").replace(/^66/, "0");
export const normHn = (h: string | null | undefined) => (h ?? "").replace(/\D/g, "").replace(/^0+/, "");

/** เลยวันนัดแล้ว (นับตั้งแต่วันถัดจากวันนัด) แต่ยังไม่ได้หักในใบเสร็จหรือคืนเงิน · ไม่มีวันนัด = ไม่นับ */
export const depositOverdue = (d: Pick<Deposit, "status" | "appoint_date">, today: string) => d.status === "open" && !!d.appoint_date && d.appoint_date < today;
