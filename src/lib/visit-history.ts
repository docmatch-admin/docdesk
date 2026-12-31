import { withRxUsage } from "./rx-capture";
import { supabaseAdmin } from "./supabase/admin";
import { cleanHisText } from "./health-book-rules";
import { hnVariants, linksOfConversation, sameHn } from "./patient-link-store";

/** การมาตรวจ 1 ครั้งจาก cache ของ iService (ovst_list) · เจ้าหน้าที่เห็นเท่านั้น ไม่ส่งให้ AI */
export interface VisitDrug { name: string; qty: number | null; unit: string | null; usage: string | null }
export interface VisitRow { vn: string; hn: string; date: string; time: string | null; doctor: string | null; rights: string | null; diagnosis: string | null; age: number | null; drugs: VisitDrug[] }
export interface VisitHistory { hn: string | null; total: number; visits: VisitRow[] }

/** ประวัติของคนไข้หลักของแชท (HN ที่ตั้งเป็นหลัก หรือของตัวเอง หรือ HN แรก) ล่าสุดก่อน */
export async function visitHistoryOf(conversationId: string, limit = 20): Promise<VisitHistory> {
  const db = supabaseAdmin();
  const [links, { data: conv }] = await Promise.all([
    linksOfConversation(conversationId),
    db.from("conversations").select("contacts(hn)").eq("id", conversationId).maybeSingle(),
  ]);
  if (!links.length) return { hn: null, total: 0, visits: [] };
  // HN หลักของแชท = contacts.hn (เหมือนกล่องนัด)
  const contact = (Array.isArray(conv?.contacts) ? conv?.contacts[0] : conv?.contacts) as { hn?: string | null } | null;
  const preferred = contact?.hn ?? null;
  const main = links.find((l) => preferred && sameHn(l.hn, preferred)) ?? links.find((l) => l.role === "patient") ?? links[0];
  return visitHistoryOfHn(main.hn, limit);
}

/** ประวัติการมาตรวจของ HN (ใหม่สุดก่อน) พร้อมยาที่ได้แต่ละครั้ง · ใช้ทั้งแผงแชท สมุดสุขภาพ และเทเลเมด · strict = อ่านไม่ได้ให้ throw ไม่คืนว่าง */
export async function visitHistoryOfHn(hn: string, limit = 20, strict = false): Promise<VisitHistory> {
  const db = supabaseAdmin();
  const main = { hn };
  const { data, count, error } = await db.from("his_visit_cache")
    .select("vn, hn, visit_date, visit_time, doctor_name, rights, diagnosis, age_y", { count: "exact" })
    .in("hn", hnVariants(main.hn))
    .order("visit_date", { ascending: false })
    .limit(limit);
  if (strict && error) throw new Error(error.message);
  const rows = (data ?? []) as { vn: string; hn: string; visit_date: string; visit_time: string | null; doctor_name: string | null; rights: string | null; diagnosis: string | null; age_y: number | null }[];
  // ยาของทุก VN ในหน้านี้: query เดียว (in vn) ไม่วนทีละครั้ง
  const drugs = new Map<string, VisitDrug[]>();
  if (rows.length) {
    const { data: d, error: drugError } = await db.from("his_visit_drug_cache").select("vn, icode, drug_name, qty, unit, usage_text").in("vn", rows.map((r) => r.vn)).order("drug_name");
    if (strict && drugError) throw new Error(drugError.message);
    // วิธีใช้ที่หมอสั่งใน EHP CiS (iService ไม่ส่งมา)
    for (const x of await withRxUsage((d ?? []) as { vn: string; icode: string; drug_name: string; qty: number | string | null; unit: string | null; usage_text: string | null }[])) {
      const list = drugs.get(x.vn) ?? [];
      list.push({ name: cleanHisText(x.drug_name), qty: x.qty == null ? null : Number(x.qty), unit: cleanHisText(x.unit) || null, usage: x.usage_text });
      drugs.set(x.vn, list);
    }
  }
  return {
    hn: main.hn,
    total: count ?? rows.length,
    visits: rows.map((r) => ({ vn: r.vn, hn: r.hn, date: r.visit_date, time: r.visit_time, doctor: r.doctor_name, rights: r.rights, diagnosis: r.diagnosis, age: r.age_y, drugs: drugs.get(r.vn) ?? [] })),
  };
}
