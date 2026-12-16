import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { parseAttendanceRange } from "@/lib/attendance-rules";
import { attendanceSummary } from "@/lib/appointment-store";

export const runtime = "nodejs";

/** แผงสรุปการมาตามนัด: ?range=7|30|month */
export async function GET(req: Request) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const range = parseAttendanceRange(new URL(req.url).searchParams.get("range"));
  try {
    return NextResponse.json(await attendanceSummary(range), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("attendance summary failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "โหลดสรุปไม่สำเร็จ" }, { status: 500 });
  }
}
