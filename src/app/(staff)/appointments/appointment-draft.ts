import { DEFAULT_SLOT_ID, type Appointment, type TimeMode } from "@/lib/appointment-rules";
import type { ChannelType } from "@/lib/types";

/** ส่วนเล็กที่ใช้นอกฟอร์มนัด แยกจากตัวฟอร์ม: หน้าแชทไม่ต้องโหลดโค้ดฟอร์มจนกว่าจะกดเปิด */
export interface AppointmentDraft {
  hn: string;
  patient_name: string;
  phone: string;
  appoint_date: string;
  time_mode: TimeMode;
  slot_id: string;
  time_start: string;
  purpose_id: string;
  purpose_text: string;
  instructions: string;
  provider: string;
  note: string;
}

export const EMPTY_DRAFT: AppointmentDraft = {
  hn: "", patient_name: "", phone: "", appoint_date: "", time_mode: "slot", slot_id: DEFAULT_SLOT_ID, time_start: "",
  purpose_id: "", purpose_text: "", instructions: "", provider: "", note: "",
};

export const draftOf = (a: Appointment): AppointmentDraft => ({
  hn: a.hn ?? "", patient_name: a.patient_name, phone: a.phone ?? "", appoint_date: a.appoint_date,
  time_mode: a.time_mode, slot_id: a.slot_id ?? DEFAULT_SLOT_ID, time_start: a.time_start.slice(0, 5),
  purpose_id: a.purpose_id ?? "", purpose_text: a.purpose_text ?? "", instructions: a.instructions ?? "",
  provider: a.provider ?? "", note: a.note ?? "",
});

export interface DeliveryResult { sent: boolean; via?: ChannelType; error?: string }
export interface SaveResult { appointment: Appointment; delivery: DeliveryResult | null; moved?: boolean; shifted?: number }

const CHANNEL_NAME: Record<string, string> = { line: "LINE", facebook: "Facebook", instagram: "Instagram", web: "แชทหน้าเว็บ" };
export const channelName = (c: string | null | undefined) => (c ? CHANNEL_NAME[c] ?? c : "");

/** ข้อความผลการส่งหลังบันทึก */
export function deliveryText(d: DeliveryResult | null | undefined): string {
  if (!d) return "";
  if (d.sent) return `ส่งข้อความนัดทาง ${channelName(d.via)} แล้ว`;
  return d.error ?? "ส่งข้อความไม่สำเร็จ";
}

export const maskPhone = (p: string) => {
  const d = p.replace(/\D/g, "");
  if (d.length === 10) return `${d.slice(0, 3)}-XXX-${d.slice(6)}`;
  if (d.length === 9) return `${d.slice(0, 2)}-XXX-${d.slice(5)}`;
  return d ? "XXX" : "";
};
export const shortHn = (hn: string) => hn.replace(/^0+(?=\d)/, "");
