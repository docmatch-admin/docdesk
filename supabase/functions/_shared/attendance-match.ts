// ตัดสินการมาตามนัดจาก visit ใน iService — ฟังก์ชันล้วน ใช้ทั้ง edge function (Deno) และเทสต์ (node)
// มาวันนัด = attended · มาวันอื่นห่างไม่เกิน WRONG_DATE_WINDOW_DAYS = wrong_date (มาผิดนัด) · ไม่พบ = no_show

export const WRONG_DATE_WINDOW_DAYS = 7;

const DAY = 86_400_000;
const dayNum = (d: string) => Date.parse(`${d}T12:00:00Z`) / DAY;

export type AttendanceDecision = { status: "attended" } | { status: "wrong_date"; on: string } | { status: "no_show" };

/**
 * visitDates: วันที่ HN นี้มาตรวจ (YYYY-MM-DD)
 * createdDate: วันที่ลงนัด — visit วันนั้นหรือก่อนนั้นคือครั้งที่ทำนัด ไม่นับเป็นการมาตามนัดนี้
 * usedDates: วันที่ visit ถูกนับให้นัดอื่นของคนเดียวกันแล้ว (มาตามนัดวันนั้น / มาผิดนัดวันนั้น) ห้ามนับซ้ำ
 *   เช่น วัคซีนเข็ม 3 มาวันที่ 10 → ไม่ใช่ "เข็ม 4 มาผิดนัดวันที่ 10"
 */
export function decideAttendance(appointDate: string, visitDates: Iterable<string>, createdDate: string, usedDates: Iterable<string> = []): AttendanceDecision {
  const used = new Set(usedDates);
  const dates = [...new Set(visitDates)];
  if (dates.includes(appointDate)) return { status: "attended" };
  const target = dayNum(appointDate);
  const near = dates
    .filter((d) => d > createdDate && !used.has(d) && Math.abs(dayNum(d) - target) <= WRONG_DATE_WINDOW_DAYS)
    // ใกล้วันนัดที่สุด เท่ากันเลือกวันหลัง (มาช้า) ก่อน
    .sort((a, b) => Math.abs(dayNum(a) - target) - Math.abs(dayNum(b) - target) || b.localeCompare(a));
  return near.length ? { status: "wrong_date", on: near[0] } : { status: "no_show" };
}

/** HN → วันที่มาตรวจ (HN เทียบแบบตัด 0 ข้างหน้า: 000005077 = 5077) */
export const normHn = (hn: string) => hn.trim().replace(/^0+/, "");
export function visitDatesByHn(visits: { hn: string; date: string }[]) {
  const m = new Map<string, Set<string>>();
  for (const v of visits) {
    if (!v.hn?.trim() || !v.date) continue;
    const k = normHn(v.hn);
    if (!m.has(k)) m.set(k, new Set());
    m.get(k)!.add(v.date.slice(0, 10));
  }
  return m;
}
