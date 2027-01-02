import { addDays } from "./appointment-rules";

/**
 * ยาใกล้หมด (เทสต์ scripts/refill.test.mjs)
 * - เฉพาะยาประจำที่คลินิกจ่ายและรู้วันหมด: ใช้ตั้งแต่ 14 วันขึ้นไป ไม่ใช่ยาใช้เมื่อมีอาการ ไม่ใช่ยาที่ต้องกินจนหมด
 * - ขึ้นตั้งแต่ 7 วันก่อนหมด ถึง 14 วันหลังหมด · ได้ยาชื่อเดียวกันรอบใหม่แล้ว = ใช้วันหมดล่าสุด
 */
export const REFILL_BEFORE = 7, REFILL_AFTER = 14, REFILL_MIN_DAYS = 14;
export interface RefillMed { name: string; start_date: string; end_date: string | null; source: string; active: boolean; prn?: boolean | null }
export interface RefillInfo { endDate: string; daysLeft: number; names: string[] }

const diff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);

export function refillOf(meds: RefillMed[], today: string, isCourse: (name: string) => boolean): RefillInfo | null {
  const latest = new Map<string, RefillMed>();
  for (const m of meds) {
    if (!m.active || m.source !== "clinic" || m.prn) continue;
    const cur = latest.get(m.name);
    // ไม่มีวันหมด = ใช้ต่อเนื่อง ถือว่ายังมียา
    if (!cur || (cur.end_date && (!m.end_date || m.end_date > cur.end_date))) latest.set(m.name, m);
  }
  const from = addDays(today, -REFILL_AFTER), to = addDays(today, REFILL_BEFORE);
  const due = [...latest.values()].filter((m) => m.end_date && m.end_date >= from && m.end_date <= to && diff(m.start_date, m.end_date) + 1 >= REFILL_MIN_DAYS && !isCourse(m.name));
  if (!due.length) return null;
  const endDate = due.map((m) => m.end_date!).sort()[0];
  return { endDate, daysLeft: diff(today, endDate), names: due.sort((a, b) => a.end_date!.localeCompare(b.end_date!) || a.name.localeCompare(b.name)).map((m) => m.name.toUpperCase()) };
}

/** "หมด 12/01/70" → ข้อความสั้น: เหลือ 3 วัน · หมดวันนี้ · หมดแล้ว 2 วัน */
export const refillText = (daysLeft: number) => (daysLeft > 0 ? `เหลือ ${daysLeft} วัน` : daysLeft === 0 ? "หมดวันนี้" : `หมดแล้ว ${-daysLeft} วัน`);
