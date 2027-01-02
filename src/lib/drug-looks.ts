import { lookOn, unitKind, type DrugLook, type LookRow, type UnitKind } from "./drug-look-rules";
import { supabaseAdmin } from "./supabase/admin";

const db = () => supabaseAdmin();
export async function looksFor(icodes: string[]): Promise<LookRow[]> {
  const ids = [...new Set(icodes)];
  if (!ids.length) return [];
  // ยังไม่ได้รัน migration 106 = error → ถือว่ายังไม่มีใครตั้ง
  const { data } = await db().from("hb_drug_looks").select("*").in("icode", ids);
  return (data ?? []) as LookRow[];
}

export interface MedFace { look: DrugLook | null; unit: UnitKind | null }
/** รูปยาของแต่ละรายการในสมุด: สีจริงที่ตั้งไว้ ณ วันที่จ่าย · ชนิดยาจากหน่วยใน iService */
export async function facesOf(meds: { id: string; icode?: string | null; vn?: string | null; start_date: string }[]): Promise<Map<string, MedFace>> {
  const mine = meds.filter((m) => m.icode);
  const out = new Map<string, MedFace>();
  if (!mine.length) return out;
  const icodes = [...new Set(mine.map((m) => m.icode!))], vns = [...new Set(mine.flatMap((m) => (m.vn ? [m.vn] : [])))];
  const [looks, { data }] = await Promise.all([looksFor(icodes), vns.length ? db().from("his_visit_drug_cache").select("vn, icode, unit").in("vn", vns).in("icode", icodes) : Promise.resolve({ data: [] })]);
  const unit = new Map(((data ?? []) as { vn: string; icode: string; unit: string | null }[]).map((l) => [`${l.vn}:${l.icode}`, l.unit]));
  for (const m of mine) out.set(m.id, { look: lookOn(looks, m.icode!, m.start_date), unit: unitKind(unit.get(`${m.vn}:${m.icode}`)) });
  return out;
}
