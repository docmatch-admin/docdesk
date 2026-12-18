// ตัดสินการมาตามนัดจาก visit ใน iService — ฟังก์ชันล้วน ใช้ทั้ง edge function (Deno) และเทสต์ (node)
// มาวันนัด = attended · ไม่พบ visit วันนัด = no_show (เอาสถานะ "มาผิดนัด" ออกแล้ว)

export type AttendanceDecision = { status: "attended" } | { status: "no_show" };

/** visitDates: วันที่ HN นี้มาตรวจ (YYYY-MM-DD) · มาวันนัดเท่านั้นจึงนับว่ามาตามนัด */
export function decideAttendance(appointDate: string, visitDates: Iterable<string>): AttendanceDecision {
  return [...visitDates].includes(appointDate) ? { status: "attended" } : { status: "no_show" };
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
