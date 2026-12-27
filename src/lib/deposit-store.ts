import { randomBytes } from "node:crypto";
import { callModel } from "./ai";
import { detectImageType } from "./media";
import { CHAT_BUCKET, downloadFile } from "./media-store";
import { DEFAULT_CLINIC_PROFILE, getSetting } from "./mode";
import { loadAppointmentSettings } from "./appointment-store";
import { sendReply } from "./pipeline";
import { supabaseAdmin } from "./supabase/admin";
import {
  bangkokYearBe, cleanSlipReading, depositInputError, depositNo, formatBaht, looksSameTransfer, normHn, normPhone,
  type Deposit, type DepositInput, type DepositStatus, type SlipReading, depositOverdue,
} from "./deposit-rules";
import { bangkokToday } from "./appointment-rules";

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || "https://docdesk-tau.vercel.app").replace(/\/$/, "");
export const depositPublicUrl = (token: string) => `${appUrl()}/receipt/${token}`;

export class DepositError extends Error {
  status: number;
  existing?: Pick<Deposit, "id" | "receipt_no">;
  constructor(message: string, status = 400, existing?: Pick<Deposit, "id" | "receipt_no">) {
    super(message);
    this.status = status;
    this.existing = existing;
  }
}

async function logEvent(depositId: string, kind: string, staffId: string | null, detail?: Record<string, unknown>) {
  await supabaseAdmin().from("deposit_events").insert({ deposit_id: depositId, kind, staff_id: staffId, detail: detail ?? null });
}

const SLIP_SYSTEM = `คุณอ่านสลิปโอนเงินของธนาคารไทย (รวมพร้อมเพย์/แอปธนาคาร) ตอบเป็น JSON เท่านั้น:
{"is_slip": boolean, "amount": number|null, "paid_at": "ISO 8601 พร้อม +07:00"|null, "payer_name": string|null, "bank": string|null, "slip_ref": string|null}
- amount = ยอดที่โอน (ไม่ใช่ค่าธรรมเนียม) เป็นตัวเลข
- paid_at = วันเวลาที่โอนตามสลิป (เวลาไทย) ปี พ.ศ. ให้แปลงเป็น ค.ศ. (ลบ 543)
- payer_name = ชื่อผู้โอน · bank = ธนาคาร/แอปของผู้โอน · slip_ref = เลขที่รายการ/รหัสอ้างอิง
- ไม่แน่ใจช่องไหนให้เป็น null ห้ามเดา · รูปไม่ใช่สลิป is_slip=false`;

/** AI อ่านสลิปจากรูปในแชท (ลูกค้าส่งมา) · เจ้าหน้าที่ต้องตรวจกับแอปธนาคารก่อนยืนยันเสมอ */
export async function readSlip(messageId: string): Promise<SlipReading & { duplicate: Pick<Deposit, "id" | "receipt_no"> | null }> {
  const db = supabaseAdmin();
  const { data: m } = await db.from("messages").select("id, media_type, media_path, direction").eq("id", messageId).maybeSingle();
  if (!m || m.media_type !== "image" || !m.media_path) throw new DepositError("ไม่พบรูปสลิป", 404);
  const used = await db.from("deposits").select("id, receipt_no").eq("slip_message_id", messageId).limit(1).maybeSingle();
  const img = await downloadFile(CHAT_BUCKET, m.media_path as string);
  const raw = await callModel<unknown>({ task: "draft", system: SLIP_SYSTEM, user: "อ่านสลิปนี้", images: [{ data: img, mime: `image/${detectImageType(img) ?? "jpeg"}` }] })
    .catch((e) => { console.error("readSlip failed", e); return {}; });
  const reading = cleanSlipReading(raw);
  let duplicate = (used.data as Pick<Deposit, "id" | "receipt_no"> | null) ?? null;
  if (!duplicate && reading.slip_ref) {
    const { data } = await db.from("deposits").select("id, receipt_no").eq("slip_ref", reading.slip_ref).maybeSingle();
    duplicate = (data as Pick<Deposit, "id" | "receipt_no"> | null) ?? null;
  }
  return { ...reading, duplicate };
}

/** สลิปซ้ำ: เลขอ้างอิงเดียวกัน · รูปเดียวกัน · หรือยอดเท่ากันโอนห่างกันไม่เกิน 2 นาที */
async function findDuplicate(b: DepositInput, slipMessageId: string | null) {
  const db = supabaseAdmin();
  if (b.slip_ref) {
    const { data } = await db.from("deposits").select("id, receipt_no").eq("slip_ref", b.slip_ref).maybeSingle();
    if (data) return data as Pick<Deposit, "id" | "receipt_no">;
  }
  if (slipMessageId) {
    const { data } = await db.from("deposits").select("id, receipt_no").eq("slip_message_id", slipMessageId).limit(1).maybeSingle();
    if (data) return data as Pick<Deposit, "id" | "receipt_no">;
  }
  if (b.paid_at) {
    const t = Date.parse(b.paid_at);
    const { data } = await db.from("deposits").select("id, receipt_no, amount, paid_at, slip_ref")
      .gte("paid_at", new Date(t - 2 * 60_000).toISOString()).lte("paid_at", new Date(t + 2 * 60_000).toISOString()).limit(20);
    // ทั้งสองใบมีเลขอ้างอิง (ต่างกัน) = คนละรายการ แม้ยอดเท่ากันโอนเวลาใกล้กัน (มัดจำมักเป็นยอดมาตรฐาน เช่น 500)
    const hit = ((data ?? []) as (Pick<Deposit, "id" | "receipt_no" | "paid_at" | "slip_ref"> & { amount: number | string })[])
      .find((d) => !(b.slip_ref && d.slip_ref) && looksSameTransfer({ amount: Number(d.amount), paid_at: d.paid_at }, b));
    if (hit) return { id: hit.id, receipt_no: hit.receipt_no };
  }
  return null;
}

const clean = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export function parseDepositInput(raw: Record<string, unknown>): DepositInput {
  const amount = typeof raw.amount === "number" ? raw.amount : Number(String(raw.amount ?? "").replace(/[,\s]/g, ""));
  return {
    customer_name: clean(raw.customer_name, 120) ?? "", hn: clean(raw.hn, 20), phone: clean(raw.phone, 30), service: clean(raw.service, 120),
    appoint_date: clean(raw.appoint_date, 10), amount: Math.round(amount * 100) / 100, paid_at: clean(raw.paid_at, 40),
    payer_name: clean(raw.payer_name, 120), bank: clean(raw.bank, 60), slip_ref: clean(raw.slip_ref, 60)?.replace(/\s+/g, "") || null, note: clean(raw.note, 500),
  };
}

/** ออกใบรับมัดจำ: ตรวจซ้ำ → ออกเลขถัดไป (atomic) → บันทึก → ส่งให้ลูกค้าในแชท (เลือกได้) */
export async function createDeposit(b: DepositInput, opts: {
  staffId: string; conversationId?: string | null; slipMessageId?: string | null; appointmentId?: string | null; bookingId?: string | null; send?: boolean;
}, now = Date.now()): Promise<{ deposit: Deposit; sent: boolean; sendError?: string }> {
  const err = depositInputError(b);
  if (err) throw new DepositError(err);
  const dup = await findDuplicate(b, opts.slipMessageId ?? null);
  if (dup) throw new DepositError(`สลิปนี้ออกใบไปแล้ว (${dup.receipt_no})`, 409, dup);
  const db = supabaseAdmin();
  const yearBe = bangkokYearBe(now);
  const { data: seq, error: seqErr } = await db.rpc("next_deposit_seq", { p_year_be: yearBe });
  if (seqErr || typeof seq !== "number") throw new Error(`ออกเลขไม่สำเร็จ: ${seqErr?.message ?? "no seq"}`);
  const { data, error } = await db.from("deposits").insert({
    ...b, receipt_no: depositNo(yearBe, seq), year_be: yearBe, seq,
    conversation_id: opts.conversationId ?? null, slip_message_id: opts.slipMessageId ?? null,
    appointment_id: opts.appointmentId ?? null, booking_id: opts.bookingId ?? null,
    issued_by: opts.staffId, public_token: randomBytes(18).toString("base64url"),
  }).select("*").single();
  if (error) {
    if (error.code === "23505" && /slip_ref/.test(error.message)) throw new DepositError("สลิปนี้ออกใบไปแล้ว", 409);
    throw error;
  }
  const deposit = toDeposit(data);
  await logEvent(deposit.id, "issued", opts.staffId, { amount: deposit.amount });
  if (!opts.send || !deposit.conversation_id) return { deposit, sent: false };
  try {
    await sendReply({
      conversationId: deposit.conversation_id, senderType: "staff", senderId: opts.staffId, skipLearn: true,
      textTh: depositMessage(deposit),
    });
    await logEvent(deposit.id, "sent", opts.staffId);
    return { deposit, sent: true };
  } catch (e) {
    return { deposit, sent: false, sendError: e instanceof Error ? e.message : "ส่งไม่สำเร็จ" };
  }
}

export function depositMessage(d: Deposit): string {
  const lines = [
    `ได้รับเงินมัดจำ ${formatBaht(d.amount)} บาท เรียบร้อยแล้วค่ะ`,
    `ใบรับเงินมัดจำเลขที่ ${d.receipt_no}`,
    d.service ? `บริการ: ${d.service}` : "",
    `ดู/บันทึกใบรับเงิน: ${depositPublicUrl(d.public_token)}`,
    "วันที่มารับบริการ ยอดนี้จะหักจากค่าบริการให้ค่ะ",
  ];
  return lines.filter(Boolean).join("\n");
}

const toDeposit = (r: unknown): Deposit => {
  const d = r as Deposit & { amount: number | string };
  return { ...d, amount: Number(d.amount) };
};

export interface DepositListFilter { status?: DepositStatus | "all" | "overdue"; q?: string; conversationId?: string; page?: number; pageSize?: number }

/** รายการมัดจำ (แบ่งหน้า ไม่โหลดทั้งหมด) */
export async function listDeposits(f: DepositListFilter = {}) {
  const size = Math.min(Math.max(f.pageSize ?? 20, 1), 100);
  const page = Math.max(f.page ?? 1, 1);
  let q = supabaseAdmin().from("deposits").select("*", { count: "exact" }).order("created_at", { ascending: false }).range((page - 1) * size, page * size - 1);
  if (f.status === "overdue") q = q.eq("status", "open").lt("appoint_date", bangkokToday());
  else if (f.status && f.status !== "all") q = q.eq("status", f.status);
  if (f.conversationId) q = q.eq("conversation_id", f.conversationId);
  const term = f.q?.trim().replace(/[%,()]/g, "");
  if (term) q = q.or(`receipt_no.ilike.%${term}%,customer_name.ilike.%${term}%,phone.ilike.%${term}%,hn.ilike.%${term}%`);
  const { data, count, error } = await q;
  if (error) throw error;
  return { rows: (data ?? []).map(toDeposit), total: count ?? 0, page, pageSize: size };
}

export async function depositTotals() {
  const { data } = await supabaseAdmin().from("deposits").select("amount, appoint_date").eq("status", "open");
  const rows = (data ?? []) as { amount: number | string; appoint_date: string | null }[];
  const today = bangkokToday();
  return { openCount: rows.length, openAmount: rows.reduce((s, r) => s + Number(r.amount), 0), overdueCount: rows.filter((r) => depositOverdue({ status: "open", appoint_date: r.appoint_date }, today)).length };
}

export async function getDeposit(id: string) {
  const db = supabaseAdmin();
  const [{ data }, { data: events }] = await Promise.all([
    db.from("deposits").select("*").eq("id", id).maybeSingle(),
    db.from("deposit_events").select("kind, staff_id, detail, created_at").eq("deposit_id", id).order("created_at"),
  ]);
  return data ? { deposit: toDeposit(data), events: events ?? [] } : null;
}

/** คืนเงิน (admin): เลขที่ไม่หาย สถานะเป็นคืนเงินแล้ว */
export async function refundDeposit(id: string, staffId: string, reason: string) {
  const r = reason.trim();
  if (!r) throw new DepositError("กรอกเหตุผลการคืนเงิน");
  const { data } = await supabaseAdmin().from("deposits")
    .update({ status: "refunded", refunded_at: new Date().toISOString(), refund_reason: r.slice(0, 300), refunded_by: staffId, updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "open").select("id").maybeSingle();
  if (!data) throw new DepositError("คืนเงินได้เฉพาะมัดจำที่ยังค้างอยู่", 409);
  await logEvent(id, "refunded", staffId, { reason: r });
}

/** โยกไปนัดใหม่: มัดจำยังค้างอยู่ เปลี่ยนแค่วันนัด/บริการที่ผูกไว้ */
export async function moveDeposit(id: string, staffId: string, b: { appoint_date?: unknown; service?: unknown; appointment_id?: unknown }) {
  const date = clean(b.appoint_date, 10);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new DepositError("วันนัดไม่ถูกต้อง");
  const patch: Record<string, unknown> = { appoint_date: date, updated_at: new Date().toISOString() };
  if (b.service !== undefined) patch.service = clean(b.service, 120);
  if (b.appointment_id !== undefined) patch.appointment_id = clean(b.appointment_id, 40);
  const { data } = await supabaseAdmin().from("deposits").update(patch).eq("id", id).eq("status", "open").select("id").maybeSingle();
  if (!data) throw new DepositError("โยกได้เฉพาะมัดจำที่ยังค้างอยู่", 409);
  await logEvent(id, "moved", staffId, { appoint_date: date });
}

/** หน้าใบรับเงินสาธารณะ (ลิงก์ในแชท): หน้าตาเดียวกับใบเสร็จ (HN + ชื่อผู้รับเงิน) แต่ไม่มีเบอร์โทรหรือข้อมูลภายในอื่น */
export async function publicDeposit(token: string) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(token)) return null;
  const { data } = await supabaseAdmin().from("deposits")
    .select("receipt_no, customer_name, hn, service, appoint_date, amount, paid_at, bank, status, used_receipt_no, created_at, issued_by").eq("public_token", token).maybeSingle();
  if (!data) return null;
  const issuedBy = (data as { issued_by: string | null }).issued_by;
  const collector = issuedBy
    ? ((await supabaseAdmin().from("staff").select("display_name").eq("id", issuedBy).maybeSingle()).data as { display_name?: string } | null)?.display_name ?? null
    : null;
  const [settings, profile] = await Promise.all([loadAppointmentSettings(), getSetting<{ name?: string }>("clinic_profile", DEFAULT_CLINIC_PROFILE)]);
  return {
    deposit: { ...data, issued_by: undefined, amount: Number((data as { amount: number | string }).amount) } as Pick<Deposit, "receipt_no" | "customer_name" | "hn" | "service" | "appoint_date" | "amount" | "paid_at" | "bank" | "status" | "used_receipt_no" | "created_at">,
    collector,
    clinic: { name: profile?.name?.trim() || DEFAULT_CLINIC_PROFILE.name, address: settings.clinic_address, phone: settings.clinic_phone },
  };
}

// ---------------------------------------------------------------------------
// API สำหรับระบบใบเสร็จ (happiwell-issue-receipt): ค้นมัดจำค้าง / หักแล้ว
// ---------------------------------------------------------------------------
export interface OpenDepositMatch { id: string; receipt_no: string; customer_name: string; hn: string | null; phone: string | null; service: string | null; appoint_date: string | null; amount: number; paid_at: string | null; match: "hn" | "phone" | "name" }

/** มัดจำค้างของคนไข้: HN ตรงก่อน แล้วเบอร์ แล้วชื่อ (ชื่อต้องยาวพอ กันเจอคนอื่น) */
export async function findOpenDeposits(q: { hn?: string | null; phone?: string | null; name?: string | null }): Promise<OpenDepositMatch[]> {
  const { data } = await supabaseAdmin().from("deposits")
    .select("id, receipt_no, customer_name, hn, phone, service, appoint_date, amount, paid_at").eq("status", "open").order("created_at").limit(500);
  const rows = ((data ?? []) as (Omit<OpenDepositMatch, "match" | "amount"> & { amount: number | string })[]).map((r) => ({ ...r, amount: Number(r.amount) }));
  const hn = normHn(q.hn), phone = normPhone(q.phone), name = (q.name ?? "").replace(/\s+/g, "").replace(/^(นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|ms\.?|miss)/i, "");
  const out: OpenDepositMatch[] = [];
  for (const r of rows) {
    const rn = r.customer_name.replace(/\s+/g, "").replace(/^(นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|ms\.?|miss)/i, "");
    if (hn && normHn(r.hn) === hn) out.push({ ...r, match: "hn" });
    else if (phone.length >= 9 && normPhone(r.phone) === phone) out.push({ ...r, match: "phone" });
    else if (name.length >= 4 && (rn.includes(name) || name.includes(rn)) && rn.length >= 4) out.push({ ...r, match: "name" });
  }
  const rank = { hn: 0, phone: 1, name: 2 } as const;
  return out.sort((a, b) => rank[a.match] - rank[b.match]);
}

/**
 * ระบบใบเสร็จหักมัดจำแล้ว: ใช้ได้ครั้งเดียว (status open → used)
 * patient = HN/ชื่อคนไข้จาก visit ในใบเสร็จ: เก็บไว้ (used_hn) + ใส่ HN ให้ใบมัดจำที่ยังไม่มี HN
 * แชทที่ส่งสลิปยังไม่ผูกอัตโนมัติ — แผงข้อมูลลูกค้าจะแนะนำให้แอดมินกดยืนยันเอง
 */
export async function markDepositUsed(id: string, receiptNo: string, patient?: { hn?: string | null; name?: string | null }) {
  const no = receiptNo.trim().slice(0, 40);
  if (!no) throw new DepositError("ต้องมีเลขใบเสร็จ");
  const hn = patient?.hn?.trim().slice(0, 30) || null;
  const name = patient?.name?.trim().slice(0, 200) || null;
  const db = supabaseAdmin();
  const { data } = await db.from("deposits")
    .update({ status: "used", used_at: new Date().toISOString(), used_receipt_no: no, used_hn: hn, used_patient_name: name, link_dismissed: false, updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "open").select("id, receipt_no, amount, hn").maybeSingle();
  if (!data) throw new DepositError("มัดจำนี้ใช้ไปแล้วหรือคืนเงินแล้ว", 409);
  if (hn && !(data.hn as string | null)?.trim()) await db.from("deposits").update({ hn }).eq("id", id);
  await logEvent(id, "used", null, { receipt_no: no, hn, patient_name: name });
  return { id: data.id as string, receipt_no: data.receipt_no as string, amount: Number(data.amount) };
}

/** ใบเสร็จถูกยกเลิก: คืนสถานะมัดจำเป็นค้างอยู่ (เฉพาะที่ผูกกับใบเสร็จนั้น) */
export async function releaseDeposit(id: string, receiptNo: string) {
  const { data } = await supabaseAdmin().from("deposits")
    .update({ status: "open", used_at: null, used_receipt_no: null, used_hn: null, used_patient_name: null, updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "used").eq("used_receipt_no", receiptNo.trim()).select("id").maybeSingle();
  if (!data) throw new DepositError("ไม่พบมัดจำที่ผูกกับใบเสร็จนี้", 409);
  await logEvent(id, "released", null, { receipt_no: receiptNo });
}
