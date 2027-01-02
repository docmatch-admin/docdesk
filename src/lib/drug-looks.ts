import { isCapsuleUnit, lookOn, parseLook, type DrugLook, type LookRow } from "./drug-look-rules";
import { isDate } from "./health-book-rules";
import { supabaseAdmin } from "./supabase/admin";

const db = () => supabaseAdmin();
export async function looksFor(icodes: string[]): Promise<LookRow[]> {
  const ids = [...new Set(icodes)];
  if (!ids.length) return [];
  // ยังไม่ได้รัน migration 106 = error → ถือว่ายังไม่มีใครตั้ง
  const { data } = await db().from("hb_drug_looks").select("icode, from_date, shape, color1, color2").in("icode", ids);
  return (data ?? []) as LookRow[];
}

export interface MedFace { look: DrugLook | null; capsule: boolean }
/** รูปยาของแต่ละรายการในสมุด: สีจริงที่ตั้งไว้ ณ วันที่จ่าย · แคปซูลหรือไม่ จากหน่วยใน iService */
export async function facesOf(meds: { id: string; icode?: string | null; vn?: string | null; start_date: string }[]): Promise<Map<string, MedFace>> {
  const mine = meds.filter((m) => m.icode);
  const out = new Map<string, MedFace>();
  if (!mine.length) return out;
  const icodes = [...new Set(mine.map((m) => m.icode!))], vns = [...new Set(mine.flatMap((m) => (m.vn ? [m.vn] : [])))];
  const [looks, { data }] = await Promise.all([looksFor(icodes), vns.length ? db().from("his_visit_drug_cache").select("vn, icode, unit").in("vn", vns).in("icode", icodes) : Promise.resolve({ data: [] })]);
  const unit = new Map(((data ?? []) as { vn: string; icode: string; unit: string | null }[]).map((l) => [`${l.vn}:${l.icode}`, l.unit]));
  for (const m of mine) out.set(m.id, { look: lookOn(looks, m.icode!, m.start_date), capsule: isCapsuleUnit(unit.get(`${m.vn}:${m.icode}`)) });
  return out;
}

/** ตั้งรูปยาที่จ่ายตั้งแต่วันนั้นเป็นต้นไป · ตั้งซ้ำวันเดิม = แก้ · look ว่าง = ลบที่ตั้งของวันนั้น */
export async function saveLook(icode: string, day: unknown, raw: unknown, staffId: string): Promise<DrugLook | null> {
  if (!isDate(day)) throw new Error("วันที่ไม่ถูกต้อง");
  const look = parseLook(raw);
  if (raw !== null && !look) throw new Error("เลือกรูปและสียา");
  // ยาเดิมหน้าตาเดิม: ไม่ต้องเพิ่มแถว
  const cur = lookOn(await looksFor([icode]), icode, day);
  if (look && cur && JSON.stringify(cur) === JSON.stringify(look)) return look;
  const { error } = look
    ? await db().from("hb_drug_looks").upsert({ icode, from_date: day, shape: look.shape, color1: look.c1, color2: look.c2, staff_id: staffId, updated_at: new Date().toISOString() }, { onConflict: "icode,from_date" })
    : await db().from("hb_drug_looks").delete().eq("icode", icode).eq("from_date", day);
  if (error) throw new Error("บันทึกรูปยาไม่สำเร็จ");
  return look ?? lookOn(await looksFor([icode]), icode, day);
}
