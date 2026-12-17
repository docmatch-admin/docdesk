import { NextResponse } from "next/server";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { HbStaffError, hbSettings, saveHbSettings } from "@/lib/health-book-staff";

export const runtime = "nodejs";

/** ตั้งค่าสมุดสุขภาพ: เกณฑ์ความดัน/น้ำตาล · รหัสยาที่นับเป็นวัคซีน · agent ดูได้ admin แก้ได้ */
export async function GET() {
  const { error } = await requireStaff();
  if (error) return error;
  return NextResponse.json(await hbSettings(), { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  try {
    return NextResponse.json(await saveHbSettings(b));
  } catch (e) {
    return e instanceof HbStaffError ? NextResponse.json({ error: e.message }, { status: e.status }) : NextResponse.json({ error: "บันทึกไม่สำเร็จ" }, { status: 500 });
  }
}
