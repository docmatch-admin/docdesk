import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { staffEkgUrl } from "@/lib/ekg-store";
import { labErrorResponse } from "@/lib/lab-http";

export const runtime = "nodejs";

/** เจ้าหน้าที่เปิดไฟล์ EKG: ลิงก์อายุ 10 นาที (ไม่นับเป็นการเปิดดูของคนไข้) */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireStaff();
  if (error) return error;
  try {
    return NextResponse.redirect(await staffEkgUrl((await params).id), { status: 303, headers: { "Cache-Control": "no-store" } });
  } catch (e) { return labErrorResponse(e, "ekg:file"); }
}
