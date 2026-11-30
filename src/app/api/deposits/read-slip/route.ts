import { NextResponse } from "next/server";
import { denySensitiveChat, requireStaff } from "@/lib/auth";
import { DepositError, readSlip } from "@/lib/deposit-store";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;

/** { messageId } → ค่าที่ AI อ่านจากสลิป (เจ้าหน้าที่ตรวจก่อนยืนยัน) */
export async function POST(req: Request) {
  const { canViewSensitive, error } = await requireStaff();
  if (error) return error;
  const b = (await req.json().catch(() => ({}))) as { messageId?: unknown };
  if (typeof b.messageId !== "string") return NextResponse.json({ error: "bad request" }, { status: 400 });
  const { data: m } = await supabaseAdmin().from("messages").select("conversation_id").eq("id", b.messageId).maybeSingle();
  if (!m) return NextResponse.json({ error: "ไม่พบข้อความ" }, { status: 404 });
  const denied = await denySensitiveChat(m.conversation_id as string, canViewSensitive);
  if (denied) return denied;
  try {
    return NextResponse.json({ reading: await readSlip(b.messageId) });
  } catch (e) {
    if (e instanceof DepositError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
