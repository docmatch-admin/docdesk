import { supabaseAdmin } from "./supabase/admin";

/**
 * ผูก HN ให้บัญชี LINE ในฐานะ "คนไข้เอง": ย้ายสมุดที่บัญชีนี้บันทึกเองให้ตัวเอง (hb_people relation = self) ไปอยู่กับ HN
 * ยา ค่าความดัน/น้ำตาล วัคซีน ย้ายตาม แล้วลบชื่อซ้ำ · สมุดของลูก/พ่อแม่ที่เพิ่มเองไม่แตะ
 * คืนจำนวนคนที่ย้าย · ผิดพลาดไม่ทำให้การผูก HN ล้ม (ผู้เรียกจับ error)
 */
export async function mergeSelfBookIntoHn(lineUserId: string, rawHn: string): Promise<number> {
  const t = rawHn.trim();
  if (!/^\d{1,9}$/.test(t)) return 0;
  const target = `hn:${t.padStart(9, "0")}`;
  const db = supabaseAdmin();
  const { data } = await db.from("hb_people").select("id").eq("line_user_id", lineUserId).eq("relation", "self");
  const selves = (data ?? []) as { id: string }[];
  for (const p of selves) {
    const from = `p:${p.id}`;
    await Promise.all([
      db.from("hb_meds").update({ subject: target }).eq("subject", from),
      db.from("hb_vitals").update({ subject: target }).eq("subject", from),
      db.from("hb_vaccines").update({ subject: target }).eq("subject", from),
    ]);
    await db.from("hb_prefs").update({ active_subject: target }).eq("line_user_id", lineUserId).eq("active_subject", from);
    await db.from("hb_people").delete().eq("id", p.id);
  }
  return selves.length;
}
