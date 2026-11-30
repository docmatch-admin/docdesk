import { addDays, daysBetween } from "./appointment-rules";

/**
 * นัดซ้ำ: นัดครั้งต่อไป = วันที่มาตรวจ + ระยะห่างเท่านัดเดิม
 * previous = ระยะจากนัดก่อนหน้าของคนไข้คนนี้ (เรื่องเดียวกัน) · preset = default_days ของเหตุผลนัด (เช่น ยาคุม 90 วัน)
 * booked = นัดนี้ลงไว้ล่วงหน้ากี่วัน (ใช้เฉพาะปุ่มนัดซ้ำที่กดเอง ไม่ใช้เด้ง popup เพราะกว้างเกินไป)
 */
export type RepeatSource = "previous" | "preset" | "booked";
export interface RepeatInterval { days: number; source: RepeatSource }

/** popup อัตโนมัติเด้งเฉพาะระยะตั้งแต่ 7 วัน (ยาคุม วัคซีน ตรวจติดตาม) ไม่เด้งทุกครั้งที่นัดดูแผล 2-3 วัน */
export const MIN_AUTO_REPEAT_DAYS = 7;

export function repeatInterval(i: {
  thisDate: string; prevDate?: string | null; presetDays?: number | null; createdDate?: string | null; allowBooked?: boolean;
}): RepeatInterval | null {
  const min = i.allowBooked ? 1 : MIN_AUTO_REPEAT_DAYS;
  if (i.prevDate) {
    const d = daysBetween(i.prevDate, i.thisDate);
    if (d >= min) return { days: d, source: "previous" };
  }
  if (i.presetDays && i.presetDays >= min) return { days: i.presetDays, source: "preset" };
  if (i.allowBooked && i.createdDate) {
    const d = daysBetween(i.createdDate, i.thisDate);
    if (d >= 1) return { days: d, source: "booked" };
  }
  return null;
}

export const repeatDate = (visitDate: string, days: number) => addDays(visitDate, days);

/** ข้อความอธิบายที่มาของระยะ ให้เจ้าหน้าที่ตรวจได้ */
export function repeatReason(r: RepeatInterval, purpose: string): string {
  if (r.source === "previous") return `เท่ากับระยะนัดก่อนหน้า (${r.days} วัน)`;
  if (r.source === "preset") return `ตามค่ามาตรฐานของ "${purpose || "เหตุผลนัดนี้"}" (${r.days} วัน)`;
  return `เท่ากับระยะที่ลงนัดนี้ไว้ล่วงหน้า (${r.days} วัน)`;
}
