import { NextResponse } from "next/server";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { PointsError, pointsConfig, savePointsConfig } from "@/lib/health-points";

export const runtime = "nodejs";

/** ตั้งค่าแต้มสุขภาพ · agent ดูได้ admin แก้ได้ */
export async function GET() {
  const { error } = await requireStaff();
  if (error) return error;
  return NextResponse.json(await pointsConfig(), { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: Request) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const b = await req.json().catch(() => null);
  try { return NextResponse.json(await savePointsConfig(user.id, b)); }
  catch (e) { return e instanceof PointsError ? NextResponse.json({ error: e.message }, { status: e.status }) : NextResponse.json({ error: "บันทึกไม่สำเร็จ" }, { status: 500 }); }
}
