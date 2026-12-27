import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { telemedDoctors, telemedEnabled, TelemedError } from "@/lib/telemed-client";

export const runtime = "nodejs";

/** แพทย์ที่รับปรึกษาออนไลน์ · enabled = false: ยังไม่ได้เชื่อมเทเลเมด */
export async function GET() {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  if (!telemedEnabled()) return NextResponse.json({ enabled: false, doctors: [] });
  try {
    return NextResponse.json({ enabled: true, doctors: await telemedDoctors() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ enabled: true, doctors: [], error: e instanceof TelemedError ? e.message : "โหลดรายชื่อแพทย์ไม่สำเร็จ" }, { status: 502 });
  }
}
