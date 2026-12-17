import { NextResponse } from "next/server";
import { denySensitiveChat, requireStaff } from "@/lib/auth";
import { panelData, setPanelCollapsed } from "@/lib/health-book-staff";

export const runtime = "nodejs";

/** กล่องสมุดสุขภาพในแผงข้อมูลลูกค้า: request เดียวได้ทั้งข้อมูลและสถานะพับ · ไม่ใช่แชท LINE / ยังไม่ผูก HN = { book: null } */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, canViewSensitive, error } = await requireStaff();
  if (error) return error;
  const { id } = await params;
  const denied = await denySensitiveChat(id, canViewSensitive);
  if (denied) return denied;
  try {
    return NextResponse.json({ book: await panelData(user.id, id) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ book: null });
  }
}

/** จำการพับ/ขยายกล่อง (ต่อเจ้าหน้าที่ ทุกเครื่อง) */
export async function PUT(req: Request) {
  const { user, error } = await requireStaff();
  if (error) return error;
  const b = (await req.json().catch(() => null)) as { collapsed?: unknown } | null;
  if (typeof b?.collapsed !== "boolean") return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  try {
    await setPanelCollapsed(user.id, b.collapsed);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "บันทึกไม่สำเร็จ" }, { status: 500 });
  }
}
