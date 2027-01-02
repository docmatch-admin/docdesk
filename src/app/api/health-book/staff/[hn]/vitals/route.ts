import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { bookVitals90, HbStaffError } from "@/lib/health-book-staff";

export const runtime = "nodejs";

/** ความดัน/น้ำตาลย้อนหลัง 90 วันของกราฟในสมุด (โหลดเมื่อกด 90 วัน) */
export async function GET(_req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  try {
    return NextResponse.json({ vitals: await bookVitals90(decodeURIComponent((await params).hn)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return e instanceof HbStaffError ? NextResponse.json({ error: e.message }, { status: e.status }) : NextResponse.json({ error: "โหลดไม่สำเร็จ" }, { status: 500 });
  }
}
