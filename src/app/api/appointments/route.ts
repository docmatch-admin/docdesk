import { NextResponse } from "next/server";
import { denySensitiveChat, requireAppointmentStaff } from "@/lib/auth";
import { appointmentErrorResponse } from "@/lib/appointment-http";
import { APPT_PAGE_SIZE, appointmentCallCounts, appointmentTabCounts, createAppointment, LIST_LIMIT, listAppointments, listAppointmentsPage, upcomingAppointmentHns } from "@/lib/appointment-store";
import { parseDate } from "@/lib/appointment-rules";

export const runtime = "nodejs";

/** หน้านัดหมาย: ?tab=today|tomorrow|all&q=&from=&to=&status=&purpose=<preset id>|none badge ทุกแท็บใช้ตัวกรองชุดเดียวกับรายการ */
export async function GET(req: Request) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const u = new URL(req.url);
  if (u.searchParams.get("upcoming_hns")) return NextResponse.json({ hns: await upcomingAppointmentHns() }, { headers: { "Cache-Control": "no-store" } });
  if (u.searchParams.get("counts")) return NextResponse.json({ counts: await appointmentCallCounts() }, { headers: { "Cache-Control": "no-store" } });
  const tab = u.searchParams.get("tab");
  const filters = {
    q: u.searchParams.get("q") ?? "",
    from: parseDate(u.searchParams.get("from")),
    to: parseDate(u.searchParams.get("to")),
    purpose: u.searchParams.get("purpose"),
    status: u.searchParams.get("status"),
    includeCancelled: u.searchParams.get("include_cancelled") === "1",
    queue: (["call", "reschedule", "noshow"] as const).find((k) => k === u.searchParams.get("queue")) ?? null,
  };
  const listTab = tab === "today" || tab === "all" ? tab : "tomorrow";
  // ?page= (หน้าคอม): ครั้งละ 30 นัด · ไม่ส่ง page (มือถือ/ค้นหา) = แบบเดิม
  const pageParam = Number(u.searchParams.get("page"));
  if (Number.isInteger(pageParam) && pageParam >= 1) {
    const [list, counts, tabCounts] = await Promise.all([
      listAppointmentsPage({ tab: listTab, ...filters }, pageParam),
      appointmentCallCounts(),
      appointmentTabCounts(filters),
    ]);
    return NextResponse.json({ rows: list.rows, total: list.total, page: list.page, pageSize: APPT_PAGE_SIZE, counts, tabCounts }, { headers: { "Cache-Control": "no-store" } });
  }
  const [rows, counts, tabCounts] = await Promise.all([
    listAppointments({ tab: listTab, ...filters }),
    appointmentCallCounts(),
    appointmentTabCounts(filters),
  ]);
  return NextResponse.json({ rows, counts, tabCounts, limit: LIST_LIMIT }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * ลงนัด: { hn?, patient_name, phone?, appoint_date, appoint_time, purpose?, provider?, note?, conversation_id?, booking_id? }
 * ทำนัดจากแชท (มี conversation_id) ต้องเป็นเจ้าหน้าที่ที่อ่านแชทนั้นได้ ห้องยาทำนัดจากหน้านัดหมายเท่านั้น
 */
export async function POST(req: Request) {
  const { user, role, canViewSensitive, error } = await requireAppointmentStaff();
  if (error) return error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!b.conversation_id && !(typeof b.hn === "string" && b.hn.trim())) {
    return NextResponse.json({ error: "หน้านัดหมายทำนัดได้เฉพาะคนไข้ที่มี HN — คนไข้ใหม่ให้ทำนัดจากแชท" }, { status: 400 });
  }
  if (b.conversation_id || b.booking_id) {
    if (role === "pharmacy") return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (typeof b.conversation_id === "string") {
      const denied = await denySensitiveChat(b.conversation_id, canViewSensitive);
      if (denied) return denied;
    }
  }
  try {
    return NextResponse.json(await createAppointment(b, user.id, { canLink: role !== "pharmacy" }));
  } catch (e) {
    return appointmentErrorResponse(e);
  }
}
