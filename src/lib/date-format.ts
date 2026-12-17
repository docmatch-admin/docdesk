/**
 * รูปแบบวันที่เดียวทั้งระบบ: ตัวเลข วัน/เดือน/ปี "17/12/69" (ปี พ.ศ. 2 หลัก) · ไม่ใช้ชื่อเดือน
 * ภาษาต่างประเทศใช้ ค.ศ. 4 หลัก "17/12/2026" (ลำดับ วัน/เดือน/ปี เหมือนกัน)
 */
const p2 = (n: number) => String(n).padStart(2, "0");

/** "2026-12-17" (หรือ ISO ที่ขึ้นต้นด้วยวันที่) → "17/12/69" */
export function dmy(day: string): string {
  if (!day) return "";
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return day;
  return `${p2(d)}/${p2(m)}/${p2((y + 543) % 100)}`;
}
/** "2026-12-17" → "17/12/2026" (ข้อความภาษาต่างประเทศ) */
export function dmyCE(day: string): string {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return day;
  return `${p2(d)}/${p2(m)}/${y}`;
}
/** วันที่ตามเวลาไทยของ timestamp → "YYYY-MM-DD" */
export function bkkDay(input: string | number | Date): string {
  const t = new Date(input).getTime();
  return Number.isFinite(t) ? new Date(t + 7 * 3600_000).toISOString().slice(0, 10) : "";
}
/** timestamp → "17/12/69" ตามเวลาไทย */
export const dmyAt = (input: string | number | Date) => dmy(bkkDay(input));
/** timestamp → "17/12/69 14:30" ตามเวลาไทย */
export function dmyTimeAt(input: string | number | Date): string {
  const t = new Date(input).getTime();
  if (!Number.isFinite(t)) return "";
  const s = new Date(t + 7 * 3600_000).toISOString();
  return `${dmy(s.slice(0, 10))} ${s.slice(11, 16)}`;
}
/** เดือน "2026-12" → "12/69" */
export function my(day: string): string {
  const [y, m] = day.slice(0, 7).split("-").map(Number);
  return `${p2(m)}/${p2((y + 543) % 100)}`;
}
