import type { DrugLook, UnitKind } from "./drug-look-rules";
import { slotLabel } from "./health-book-rules";

/** หน้าแรกแบบแผงยา/ตัวใหญ่: จัดยาเป็น 4 ช่วงของวัน (เทสต์ scripts/home-looks.test.mjs) */
export const PERIODS = ["เช้า", "กลางวัน", "เย็น", "ก่อนนอน"] as const;
export type Period = (typeof PERIODS)[number];
type Item = { medId: string; name: string; dose: string | null; taken: boolean; look?: DrugLook | null; unit?: UnitKind | null };
type SlotIn = { time: string; meal: "before" | "after" | null; items: Item[] };

export function groupPeriods(slots: SlotIn[]): Record<Period, (Item & { time: string; meal: SlotIn["meal"] })[]> {
  const out = { "เช้า": [], "กลางวัน": [], "เย็น": [], "ก่อนนอน": [] } as Record<Period, (Item & { time: string; meal: SlotIn["meal"] })[]>;
  for (const s of slots) for (const i of s.items) out[slotLabel(s.time).slice(2) as Period].push({ ...i, time: s.time, meal: s.meal });
  return out;
}

export type PillShape = "tablet" | "capsule" | "drop" | "tube" | "jar" | "inhaler" | "sachet" | "bottle";
/** รูปตามชนิดยา: หน่วยใน iService มาก่อน (วิธีกินมักเขียน "1 เม็ด" แม้เป็นแคปซูล) แล้วดูขนาดยาและชื่อ
 * ซองที่กินเป็นเม็ด (วิตามินซี ยาอม) = เม็ด · น้ำยาพ่นฝอยไม่ใช่กระบอกพ่น · ไม่รู้ชนิด = ขวดยา (ไม่เดาเป็นเม็ด) */
export function pillShape(name: string, dose: string | null, unit: UnitKind | null = null): PillShape {
  const d = dose ?? "", n = name.toUpperCase();
  if (unit === "capsule" || unit === "tube" || unit === "jar") return unit;
  if (/หยด|หยอด/.test(d) || /\bDROPS?\b/.test(n)) return "drop";
  if (/แคปซูล/.test(d) || /\bCAP(SULE)?S?\b/.test(n)) return "capsule";
  if (/เม็ด/.test(d)) return "tablet";
  if (unit === "sachet" || /ซอง/.test(d) || /\b(ORS|SACHETS?)\b/.test(n)) return "sachet";
  if (/INHALER|EVOHALER|ACCUHALER|TURBUHALER|\bMDI\b/.test(n) && !/SOLUTION|NEBUL/.test(n)) return "inhaler";
  return /\b(CREAM|OINT|OINTMENT)\b/.test(n) ? "tube" : "bottle";
}

const GLYPH: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75 };
/**
 * จำนวนเม็ดต่อครั้งจากขนาดยา ใช้วาดรูป: "ครึ่งเม็ด" "1/2 เม็ด" "½ เม็ด" → 0.5 · "1 เม็ดครึ่ง" "1 1/2 เม็ด" → 1.5
 * ช่วง "1-2 เม็ด" หรืออ่านไม่ได้ = 1 · เศษที่วาดไม่ได้ (เช่น 1/3) = 1 ไม่วาดผิดขนาด ข้อความขนาดยายังอยู่ข้างรูปเสมอ
 */
export function pillAmount(dose: string | null): number {
  const t = (dose ?? "").trim();
  if (/^ครึ่ง/.test(t)) return 0.5;
  if (/\d\s*[-–]\s*\d/.test(t)) return 1;
  const m = /^(?:(\d+)\s*\/\s*(\d+)|(\d+)?\s*([½¼¾])|(\d+)\s+(\d+)\s*\/\s*(\d+)|(\d+(?:\.\d+)?))\s*(.*)$/.exec(t);
  if (!m) return 1;
  let v = m[1] ? Number(m[1]) / Number(m[2]) : m[4] ? Number(m[3] ?? 0) + GLYPH[m[4]] : m[5] ? Number(m[5]) + Number(m[6]) / Number(m[7]) : Number(m[8]);
  if (/^(เม็ด\s*)?ครึ่ง/.test(m[9]) && Number.isInteger(v)) v += 0.5;
  if (!Number.isFinite(v) || v <= 0 || v > 20) return 1;
  const ok = [0.25, 0.5, 0.75].some((f) => Math.abs((v % 1) - f) < 0.001) || Number.isInteger(v);
  return ok ? v : 1;
}
/** "1/2 เม็ด" → "ครึ่งเม็ด" ให้ผู้สูงอายุอ่านง่าย */
export const doseWords = (dose: string | null) => (dose ? dose.replace(/^\s*(?:1\s*\/\s*2|½|0\.50?|ครึ่ง)\s*เม็ด/, "ครึ่งเม็ด") : dose);
