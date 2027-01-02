import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { isDate } from "@/lib/health-book-rules";
import { normalizeHn } from "@/lib/patient-link-store";
import { markRefill } from "@/lib/refill-store";

export const runtime = "nodejs";

/** แท็บยาใกล้หมด: กด "ติดต่อแล้ว" / ยกเลิก { hn, endDate, on } */
export async function POST(req: Request) {
  const { user, error } = await requireAppointmentStaff();
  if (error) return error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const hn = typeof b?.hn === "string" ? normalizeHn(b.hn) : null;
  if (!hn || !isDate(b?.endDate)) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  try {
    await markRefill(hn, b.endDate, user.id, b.on !== false);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "บันทึกไม่สำเร็จ" }, { status: 500 });
  }
}
