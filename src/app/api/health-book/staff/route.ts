import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { hbWaitCount, listBook } from "@/lib/health-book-staff";
import { parseHbTab } from "@/lib/health-book-staff-rules";

export const runtime = "nodejs";

/** หน้าสมุดสุขภาพของเจ้าหน้าที่ ?tab=wait|vaccine|users|all&date=&q=&page=&nolink=1 (12 แถวต่อหน้า) · ทุก role รวมห้องยา */
export async function GET(req: Request) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const u = new URL(req.url);
  try {
    if (u.searchParams.get("counts")) return NextResponse.json({ wait: await hbWaitCount() }, { headers: { "Cache-Control": "no-store" } });
    const data = await listBook({ tab: parseHbTab(u.searchParams.get("tab")), date: u.searchParams.get("date"), q: u.searchParams.get("q") ?? "", page: Number(u.searchParams.get("page") ?? 1), size: Number(u.searchParams.get("size") ?? 0), sort: u.searchParams.get("sort"), dir: u.searchParams.get("dir"), nolink: u.searchParams.get("nolink") === "1" });
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "โหลดไม่สำเร็จ" }, { status: 500 });
  }
}
