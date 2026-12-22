import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { refreshTodayFromHis } from "@/lib/health-book-staff";

export const runtime = "nodejs";
export const maxDuration = 60;

/** ปุ่ม "ดึงยาล่าสุด": ดึง visit + ยาของวันนี้จาก iService ทันที */
export async function POST() {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  try {
    return NextResponse.json(await refreshTodayFromHis(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("hb refresh failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ดึงจาก iService ไม่สำเร็จ ลองใหม่อีกครั้ง" }, { status: 502 });
  }
}
