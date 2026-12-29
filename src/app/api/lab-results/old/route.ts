import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { labErrorResponse } from "@/lib/lab-http";
import { finishOldLab, scanOldLabs } from "@/lib/lab-old-import";

export const runtime = "nodejs";
export const maxDuration = 60;

/** ดึงผลเก่ารายคน · { action: "scan", hn, cursor } ไล่หาและเก็บไฟล์ · { action: "finish", hn, id } อ่านค่าแล้วขึ้นสมุด (ไม่ส่ง LINE) */
export async function POST(req: Request) {
  const { user, error } = await requireStaff();
  if (error) return error;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    if (b.action === "scan") return NextResponse.json(await scanOldLabs(b.hn, b.cursor));
    if (b.action === "finish") return NextResponse.json(await finishOldLab(b.id, b.hn, user.id));
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  } catch (e) {
    return labErrorResponse(e, "lab-results:old");
  }
}
