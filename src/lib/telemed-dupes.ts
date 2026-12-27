import { hnVariants } from "./patient-link-store";
import { supabaseAdmin } from "./supabase/admin";
import { isTelemedVn } from "./telemed-rules";

/**
 * คลินิกเปิด visit ใน iService วันเดียวกันและจ่ายยาตัวเดียวกัน: ใช้ visit จริง เอายาตัวซ้ำออกจากใบเทเลเมด
 * (ไม่งั้นสมุดของคนไข้มียาตัวเดียวกันสองรายการ)
 */
export async function dropTelemedDuplicates(hn: string, since: string): Promise<void> {
  const { data: vs } = await supabaseAdmin().from("his_visit_cache").select("vn, visit_date").in("hn", hnVariants(hn)).gte("visit_date", since);
  const visits = (vs ?? []) as { vn: string; visit_date: string }[];
  const tele = visits.filter((v) => isTelemedVn(v.vn) && visits.some((o) => !isTelemedVn(o.vn) && o.visit_date === v.visit_date));
  if (!tele.length) return;
  const { data: ds } = await supabaseAdmin().from("his_visit_drug_cache").select("vn, icode").in("vn", visits.map((v) => v.vn));
  const lines = (ds ?? []) as { vn: string; icode: string }[];
  for (const t of tele) {
    const real = new Set(visits.filter((v) => !isTelemedVn(v.vn) && v.visit_date === t.visit_date).map((v) => v.vn));
    const dup = lines.filter((l) => l.vn === t.vn && lines.some((o) => real.has(o.vn) && o.icode === l.icode)).map((l) => l.icode);
    if (!dup.length) continue;
    await supabaseAdmin().from("his_visit_drug_cache").delete().eq("vn", t.vn).in("icode", dup);
    await supabaseAdmin().from("hb_meds").update({ active: false, updated_at: new Date().toISOString() }).eq("vn", t.vn).is("staff_id", null).in("icode", dup);
  }
}
