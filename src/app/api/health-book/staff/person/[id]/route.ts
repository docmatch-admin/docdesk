import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { HbStaffError, selfPersonDetail } from "@/lib/health-book-staff";

export const runtime = "nodejs";

/** แผงรายละเอียดของคนที่บันทึกเอง (ไม่มี HN) ในแท็บ "บันทึกเอง" */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const { id } = await params;
  try {
    return NextResponse.json(await selfPersonDetail(id), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return e instanceof HbStaffError ? NextResponse.json({ error: e.message }, { status: e.status }) : NextResponse.json({ error: "โหลดไม่สำเร็จ" }, { status: 500 });
  }
}
