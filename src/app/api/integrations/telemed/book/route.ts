import { NextResponse } from "next/server";
import { logSystemError } from "@/lib/health";
import { bookUrl, telemedBook } from "@/lib/telemed-book";
import { isFromTelemed } from "@/lib/telemed-client";

export const runtime = "nodejs";

/**
 * เทเลเมดขอดูสมุดสุขภาพ (รหัสลับร่วม · HN อยู่ใน body ไม่อยู่ใน URL)
 * { hn } = สมุดของคนไข้สำหรับแพทย์ · ไม่มี hn = แค่ลิงก์เปิดสมุดใน LINE
 */
export async function POST(req: Request) {
  if (!isFromTelemed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { hn?: unknown } | null;
  const headers = { "Cache-Control": "no-store" };
  if (b?.hn == null) return NextResponse.json({ url: bookUrl() }, { headers });
  try {
    const book = await telemedBook(b.hn);
    return book ? NextResponse.json({ url: bookUrl(), book }, { headers }) : NextResponse.json({ error: "HN ไม่ถูกต้อง" }, { status: 400, headers });
  } catch (e) {
    await logSystemError("telemed:book", e);
    return NextResponse.json({ error: "อ่านสมุดสุขภาพไม่สำเร็จ" }, { status: 500, headers });
  }
}
