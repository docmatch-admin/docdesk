import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { bangkokToday } from "@/lib/appointment-rules";
import { markWhatsNew } from "@/lib/whats-new-store";

export const runtime = "nodejs";

/** { read: boolean } — บันทึกว่าวันนี้เปิดแอปแล้ว (+ อ่านอัปเดตแล้ว) ของผู้ใช้ที่ล็อกอิน */
export async function POST(req: Request) {
  const { user, error } = await requireAppointmentStaff();
  if (error) return error;
  const body = await req.json().catch(() => ({}));
  try {
    await markWhatsNew(user.id, bangkokToday(), body?.read === true);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "บันทึกไม่สำเร็จ" }, { status: 500 });
  }
}
