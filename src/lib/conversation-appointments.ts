// กล่องนัดในห้องแชท: ใช้ทั้ง GET /api/conversations/[id]/appointments และ GET /api/conversations/[id] (รวมข้อมูลตอนเปิดแชท)
import { APPOINTMENT_COLUMNS, linkedAccounts } from "./appointment-store";
import { bangkokToday, type Appointment } from "./appointment-rules";
import { hnVariants, linksOfConversation, sameHn } from "./patient-link-store";
import { supabaseAdmin } from "./supabase/admin";

const OPEN = ["scheduled", "confirmed", "reschedule_requested"];

/** ใบเสร็จหักมัดจำของแชทนี้แล้ว แต่ HN ในใบเสร็จยังไม่ได้ผูกกับแชท → แนะนำให้แอดมินยืนยันผูก */
export interface DepositLinkSuggestion { id: string; receipt_no: string; used_receipt_no: string | null; used_hn: string; used_patient_name: string | null }
const NO_UUID = "00000000-0000-0000-0000-000000000000";

/**
 * กล่องขวาของแชท: นัดของทุก HN ที่ผูกกับแชท (บัญชี) นี้ แยกกลุ่มตามคนไข้
 * บัญชีเดียวผูกได้หลาย HN (ของตัวเอง + ญาติ) แต่ละกลุ่มมีบทบาทของบัญชีต่อ HN นั้น บัญชีที่รับแจ้งเตือน นัดที่ยังไม่ถึง และนัดที่ผ่านแล้ว
 * นัดที่ผูกกับแชทนี้โดยตรงแต่ไม่มี HN ที่ผูก (คนไข้ใหม่) อยู่กลุ่ม hn = null
 * (ตรวจสิทธิ์แชทลับก่อนเรียก)
 */
export async function conversationAppointments(id: string) {
  const db = supabaseAdmin();
  const today = bangkokToday();
  const [links, { data: conv }, { data: depRows }] = await Promise.all([
    linksOfConversation(id),
    db.from("conversations").select("contacts(hn)").eq("id", id).maybeSingle(),
    // ยังไม่ได้รัน migration 076 = error → ไม่มีคำแนะนำ (ไม่ทำให้กล่องนัดพัง)
    db.from("deposits").select("id, receipt_no, used_receipt_no, used_hn, used_patient_name")
      .eq("conversation_id", id).eq("status", "used").eq("link_dismissed", false).not("used_hn", "is", null).order("used_at", { ascending: false }).limit(5),
  ]);
  const contact = (Array.isArray(conv?.contacts) ? conv?.contacts[0] : conv?.contacts) as { hn?: string | null } | null;
  const primaryHn = contact?.hn ?? null;

  const hns = [...new Set(links.flatMap((l) => hnVariants(l.hn)))];
  const [{ data: byChat }, { data: byHn }] = await Promise.all([
    db.from("appointments").select(APPOINTMENT_COLUMNS).eq("conversation_id", id).order("appoint_date", { ascending: false }).limit(60),
    hns.length
      ? db.from("appointments").select(APPOINTMENT_COLUMNS).in("hn", hns).order("appoint_date", { ascending: false }).limit(120)
      : Promise.resolve({ data: [] }),
  ]);
  const seen = new Set<string>();
  const all = ([...(byChat ?? []), ...(byHn ?? [])] as unknown as Appointment[])
    // นัดที่ยกเลิกไม่แสดงในกล่องขวา (ดูได้ในหน้านัดหมาย → ทั้งหมด → รวมยกเลิก)
    .filter((a) => !a.series_done && a.status !== "cancelled" && !seen.has(a.id) && seen.add(a.id));
  const isUpcoming = (a: Appointment) => a.appoint_date >= today && OPEN.includes(a.status);
  const split = (rows: Appointment[]) => ({
    upcoming: rows.filter(isUpcoming).sort((a, b) => a.appoint_date.localeCompare(b.appoint_date) || a.time_start.localeCompare(b.time_start)),
    past: rows.filter((a) => !isUpcoming(a)).sort((a, b) => b.appoint_date.localeCompare(a.appoint_date) || b.time_start.localeCompare(a.time_start)).slice(0, 20),
  });

  // กลุ่มต่อ HN: HN หลักก่อน แล้วของตัวเอง แล้วญาติ (ผูกล่าสุดก่อน)
  const ordered = [...links].sort((a, b) =>
    Number(sameHn(b.hn, primaryHn)) - Number(sameHn(a.hn, primaryHn))
    || Number(a.role === "relative") - Number(b.role === "relative")
    || b.linked_at.localeCompare(a.linked_at));
  const groups = await Promise.all(ordered.map(async (l) => ({
    hn: l.hn,
    name: l.patient_name,
    phone: l.phone,
    role: l.role,
    primary: sameHn(l.hn, primaryHn),
    accounts: await linkedAccounts({ id: NO_UUID, hn: l.hn, conversation_id: null }),
    ...split(all.filter((a) => sameHn(a.hn, l.hn))),
  })));
  const rest = all.filter((a) => !links.some((l) => sameHn(a.hn, l.hn)));
  if (rest.length) groups.push({ hn: null as unknown as string, name: null, phone: null, role: "patient", primary: false, accounts: [], ...split(rest) });

  const primary = ordered[0] ?? null;
  const linkSuggestions = ((depRows ?? []) as DepositLinkSuggestion[])
    .filter((d) => d.used_hn?.trim() && !links.some((l) => sameHn(l.hn, d.used_hn)))
    // HN เดียวกันหลายใบ แนะนำครั้งเดียว
    .filter((d, i, arr) => arr.findIndex((x) => sameHn(x.used_hn, d.used_hn)) === i);
  return {
    groups,
    linkSuggestions,
    // ใช้กับโค้ดเดิม: HN หลัก
    link: primary ? { hn: primary.hn, patient_name: primary.patient_name, phone: primary.phone } : null,
  };
}
