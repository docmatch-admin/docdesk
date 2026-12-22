import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { reviewCandidates, reviewOne } from "@/lib/reply-review";

export const runtime = "nodejs";
export const maxDuration = 60;

/** รายการแชทที่ใช้ทดสอบ (id เท่านั้น) */
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  return NextResponse.json({ ids: await reviewCandidates() }, { headers: { "Cache-Control": "no-store" } });
}

/** { id } ทดสอบทีละแชท กันเกินเวลาของ server */
export async function POST(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (typeof id !== "string") return NextResponse.json({ error: "bad request" }, { status: 400 });
  try {
    const result = await reviewOne(id);
    if (!result) return NextResponse.json({ error: "ใช้แชทนี้ทดสอบไม่ได้" }, { status: 404 });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("reply review failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ทดสอบไม่สำเร็จ" }, { status: 500 });
  }
}
