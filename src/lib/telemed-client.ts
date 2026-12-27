import { timingSafeEqual } from "node:crypto";
import { CANCEL_PREFIX, isUuid, type TelemedDoctor, type TelemedSlot } from "./telemed-rules";

/** เรียก HappiWell Telemed ด้วยรหัสลับร่วม · ไม่ได้ตั้งค่า = ฟีเจอร์นัดออนไลน์ปิดอยู่ */
export const telemedUrl = () => (process.env.TELEMED_URL ?? "").trim().replace(/\/$/, "");
const secret = () => (process.env.TELEMED_INTEGRATION_SECRET ?? "").trim();
export const telemedEnabled = () => !!telemedUrl() && secret().length >= 24;

export class TelemedError extends Error {
  status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}

/** telemed → DocDesk: ตรวจ header x-telemed-secret */
export function isFromTelemed(req: Request): boolean {
  if (!telemedEnabled()) return false;
  const a = Buffer.from(req.headers.get("x-telemed-secret") ?? ""), b = Buffer.from(secret());
  return a.length === b.length && timingSafeEqual(a, b);
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  if (!telemedEnabled()) throw new TelemedError("ยังไม่ได้ตั้งค่าการเชื่อมเทเลเมด", 503);
  let res: Response;
  try {
    res = await fetch(`${telemedUrl()}/api/integrations/docdesk${path}`, {
      method: body === undefined ? "GET" : "POST", cache: "no-store",
      headers: { "x-docdesk-secret": secret(), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new TelemedError("ติดต่อเทเลเมดไม่ได้ ลองใหม่อีกครั้ง");
  }
  const j = (await res.json().catch(() => ({}))) as T & { error?: string };
  // 4xx มีข้อความให้เจ้าหน้าที่อ่าน (เช่น เวลานี้มีนัดแล้ว) · อย่างอื่นเป็นปัญหาระบบ
  if (!res.ok) throw new TelemedError(res.status < 500 && res.status !== 401 && j.error ? j.error : "เทเลเมดขัดข้อง ลองใหม่อีกครั้ง", res.status < 500 && res.status !== 401 ? res.status : 502);
  return j;
}

export const telemedDoctors = async () => (await call<{ doctors: TelemedDoctor[] }>("/doctors")).doctors ?? [];
export const telemedDates = async (doctorId: string) => (await call<{ dates: { date: string; open: boolean }[] }>(`/slots?doctorId=${encodeURIComponent(doctorId)}`)).dates ?? [];
export const telemedSlots = async (doctorId: string, date: string) => (await call<{ slots: TelemedSlot[] }>(`/slots?doctorId=${encodeURIComponent(doctorId)}&date=${encodeURIComponent(date)}`)).slots ?? [];

export async function bookTelemed(b: {
  doctor_id: string; scheduled_at: string; symptoms: string | null; docdesk_appointment_id: string; docdesk_conversation_id: string | null;
  patient: { name: string; phone: string | null; hn: string | null };
}): Promise<{ telemed_id: string; join_url: string | null }> {
  const r = await call<{ telemed_id: string; join_url: string | null }>("/appointments", b);
  if (!isUuid(r.telemed_id)) throw new TelemedError("เทเลเมดตอบกลับไม่ถูกต้อง");
  return r;
}
export const cancelTelemed = (telemedId: string, reason: string) => call<{ ok: boolean }>(`/appointments/${telemedId}/cancel`, { reason: `${CANCEL_PREFIX} ${reason}` });
