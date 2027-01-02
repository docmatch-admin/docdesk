import { slotLabel } from "./health-book-rules";

/** หน้าแรกแบบแผงยา/ตัวใหญ่: จัดยาเป็น 4 ช่วงของวัน (เทสต์ scripts/home-looks.test.mjs) */
export const PERIODS = ["เช้า", "กลางวัน", "เย็น", "ก่อนนอน"] as const;
export type Period = (typeof PERIODS)[number];
type Item = { medId: string; name: string; dose: string | null; taken: boolean };
type SlotIn = { time: string; meal: "before" | "after" | null; items: Item[] };

export function groupPeriods(slots: SlotIn[]): Record<Period, (Item & { time: string; meal: SlotIn["meal"] })[]> {
  const out = { "เช้า": [], "กลางวัน": [], "เย็น": [], "ก่อนนอน": [] } as Record<Period, (Item & { time: string; meal: SlotIn["meal"] })[]>;
  for (const s of slots) for (const i of s.items) out[slotLabel(s.time).slice(2) as Period].push({ ...i, time: s.time, meal: s.meal });
  return out;
}

export type PillShape = "tablet" | "capsule" | "drop" | "bottle";
/** รูปตามหน่วยที่ใช้ ไม่รู้ชนิด = ขวดยา (ไม่เดาเป็นเม็ด) */
export function pillShape(name: string, dose: string | null): PillShape {
  const d = dose ?? "", n = name.toUpperCase();
  if (/หยด|หยอด/.test(d) || /\bDROPS?\b/.test(n)) return "drop";
  if (/แคปซูล/.test(d) || /\bCAP(SULE)?S?\b/.test(n)) return "capsule";
  return /เม็ด/.test(d) ? "tablet" : "bottle";
}
