/**
 * ข้อมูลล่าสุดของแต่ละรายการ (เก็บในหน่วยความจำของแท็บเท่านั้น): กลับมาหน้าเดิมเห็นทันที แล้วดึงใหม่ทับเสมอ
 * เก่ากว่า 10 นาทีไม่ใช้ · ออกจากระบบ/หน้าล็อกอิน = ล้าง (เครื่องที่ใช้หลายคน)
 */
const MAX_AGE = 10 * 60_000, MAX_ITEMS = 40;
const snaps = new Map<string, { at: number; data: unknown }>();

export function snapshotOf<T>(key: string, now = Date.now()): T | null {
  const s = snaps.get(key);
  return s && now - s.at < MAX_AGE ? (s.data as T) : null;
}
export function saveSnapshot(key: string, data: unknown, now = Date.now()) {
  snaps.delete(key);
  snaps.set(key, { at: now, data });
  if (snaps.size > MAX_ITEMS) snaps.delete(snaps.keys().next().value!);
}
export const clearSnapshots = () => snaps.clear();
