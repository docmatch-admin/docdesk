import { addDays, daysBetween } from "./appointment-rules";

/**
 * นัดซ้ำ: ใช้กับคนไข้ที่ "มาตามนัดแล้ว" เท่านั้น (ไม่มีนัดเดิม = ไม่มีนัดซ้ำ นัดแรกใช้ค่ามาตรฐานของเหตุผลนัดตอนทำนัดตามปกติ)
 * ระยะ = จำนวนวันของนัดเดิม (วันที่ลงนัด → วันนัด) · นัดครั้งต่อไป = วันที่มา + ระยะเดียวกัน
 * คลินิกไม่มีวันปิด ไม่ต้องเลื่อนหนีวันหยุด
 */
/** popup อัตโนมัติเฉพาะนัดที่ห่างตั้งแต่ 7 วัน (ยาคุม ตรวจติดตาม) นัดดูแผล 2-3 วันไม่เด้ง · ปุ่มนัดซ้ำที่กดเองใช้ได้ทุกระยะ */
export const MIN_AUTO_REPEAT_DAYS = 7;

export function repeatDays(bookedOn: string | null | undefined, appointDate: string, min = MIN_AUTO_REPEAT_DAYS): number | null {
  if (!bookedOn) return null;
  const d = daysBetween(bookedOn, appointDate);
  return d >= Math.max(1, min) ? d : null;
}

export const repeatDate = (visitDate: string, days: number) => addDays(visitDate, days);

export const repeatReason = (days: number) => `เท่ากับระยะนัดเดิม ${days} วัน`;
