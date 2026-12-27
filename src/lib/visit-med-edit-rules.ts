import { rxPlan, type Meal } from "./health-book-staff-rules";

/**
 * แก้ยาที่จ่ายหลังบันทึกแล้ว: ที่เจ้าหน้าที่แก้ไม่ถูก EHP ทับ แต่ถ้า EHP เปลี่ยนทีหลังเป็นค่าอื่น ต้องให้เจ้าหน้าที่เลือก
 * his_base = ค่าใน EHP/iService ตอนที่แก้ เทียบกับค่าตอนนี้
 */
export interface HisLine { usage: string | null; qty: number | null; unit: string | null }
export interface HisBase { line: HisLine | null; swapOf?: string | null }
export interface EditedMed { active: boolean; dose: string | null; method: string | null; meal: Meal; times: string[] | null; prn: boolean | null; alt_day: boolean | null; qty: number | null }
/** changed = EHP เป็นค่าอื่นแล้ว · gone = EHP ไม่มียานี้แล้ว */
export type EhpDiff = { kind: "changed" | "gone"; now: HisLine | null };

const txt = (s: string | null | undefined) => (s ?? "").replace(/^#\s*/, "").replace(/\s+/g, " ").trim();
const planKey = (p: { dose: string | null; method: string | null; meal: Meal; times: string[] | null; prn: boolean | null; altDay: boolean | null }) => {
  const method = txt(p.method) || "รับประทาน";
  return JSON.stringify([txt(p.dose), method, method === "รับประทาน" ? p.meal ?? null : null, p.prn ? [] : [...(p.times ?? [])].sort(), !!p.prn, !p.prn && !!p.altDay]);
};
/** ค่าใน EHP ตรงกับที่เจ้าหน้าที่แก้ไว้แล้ว (ฝั่งไหนไม่มีค่า = ไม่เทียบช่องนั้น) */
export function sameAsEhp(m: EditedMed, now: HisLine): boolean {
  const usageOk = !txt(now.usage) || planKey(rxPlan(now.usage!, now.unit)) === planKey({ ...m, altDay: m.alt_day });
  return usageOk && (now.qty == null || m.qty == null || now.qty === m.qty);
}
export function ehpDiff(m: EditedMed, base: HisBase | null, now: HisLine | null, swapGone = false): EhpDiff | null {
  if (!base) return null;
  if (!m.active) {
    // เอาออกแล้ว: EHP เอาออกตาม = ตรงกัน · ยังเป็นของเดิม = ไม่เตือนซ้ำ · หมอเพิ่งแก้ยานี้ = ยังต้องใช้
    if (!now || (base.line && now.qty === base.line.qty && (!txt(base.line.usage) || !txt(now.usage) || txt(now.usage) === txt(base.line.usage)))) return null;
    return { kind: "changed", now };
  }
  if (!now) return base.line || (base.swapOf && swapGone) ? { kind: "gone", now: null } : null;
  if (sameAsEhp(m, now)) return null;
  if (base.line && now.qty === base.line.qty && (!txt(now.usage) || txt(now.usage) === txt(base.line.usage))) return null;
  return { kind: "changed", now };
}

/** แก้ไว้แล้วแต่ EHP ยังเป็นของเดิม (สต็อก/ใบเสร็จยังใช้ค่าใน EHP) */
export function ehpPending(m: EditedMed, base: HisBase | null, now: HisLine | null): boolean {
  if (!base) return false;
  return m.active ? !now ? !base.line : !sameAsEhp(m, now) : !!now;
}

export interface MedChange { kind: "qty" | "use" | "swap" | "add" | "remove" | "ehp"; name: string; from?: string; qtyFrom?: number | null; qtyTo?: number | null; unit?: string | null; useTo?: string }
const LABELS: Record<MedChange["kind"], string> = { qty: "จำนวน", use: "วิธีใช้", swap: "เปลี่ยนยา", add: "เพิ่มใหม่", remove: "เอาออก", ehp: "ตาม EHP" };
export const changeLabel = (c: MedChange) => LABELS[c.kind];
export const changeText = (c: MedChange) => (c.kind === "swap" ? `${c.from} → ${c.name}`
  : c.kind === "qty" ? `${c.name} · ${c.qtyFrom ?? "–"} → ${c.qtyTo ?? "–"}${c.unit ? ` ${c.unit}` : ""}`
  : c.kind === "use" && c.useTo ? `${c.name} · ${c.useTo}` : c.name);
/** จำนวนยาที่รับได้: มากกว่า 0 ถึง 9,999 ทศนิยมไม่เกิน 2 ตำแหน่ง */
export const validQty = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 9999 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
