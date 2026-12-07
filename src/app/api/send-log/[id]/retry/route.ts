import { NextResponse } from "next/server";
import { denyArchivedChat, denySensitiveChat, requireStaff } from "@/lib/auth";
import { LineQuotaError } from "@/lib/channels/line-log";
import { sendReply } from "@/lib/pipeline";
import { claimFailedSend, failedOf, finishFailedSend, releaseFailedSend } from "@/lib/send-log";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * ปุ่ม "ส่งอีกครั้ง" ของข้อความที่ส่งไม่สำเร็จ (send_log)
 * ส่งในนามเจ้าหน้าที่ที่กด ไม่นำไปเรียนรู้ · ล้มอีก = มีแถว failed ใหม่แทนแถวเดิม
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, canViewSensitive, error } = await requireStaff();
  if (error) return error;
  const { id } = await params;
  const { data: row } = await supabaseAdmin().from("send_log").select("conversation_id, status, resolved_at").eq("id", id).maybeSingle();
  if (!row?.conversation_id) return NextResponse.json({ error: "ไม่พบข้อความนี้" }, { status: 404 });
  const denied = await denySensitiveChat(row.conversation_id as string, canViewSensitive);
  if (denied) return denied;
  const archived = await denyArchivedChat(row.conversation_id as string);
  if (archived) return archived;

  const claimed = await claimFailedSend(id);
  if (!claimed) return NextResponse.json({ error: "ข้อความนี้ถูกส่งอีกครั้งไปแล้ว", code: "already" }, { status: 409 });
  if (claimed.kind !== "text" || !claimed.body_th?.trim()) {
    await releaseFailedSend(id);
    return NextResponse.json({ error: "ส่งอีกครั้งได้เฉพาะข้อความ" }, { status: 400 });
  }
  try {
    const res = await sendReply({
      conversationId: claimed.conversation_id,
      textTh: claimed.body_th,
      senderType: "staff",
      senderId: user.id,
      skipTranslate: claimed.skip_translate,
      skipLearn: true,
    });
    await finishFailedSend(id, true);
    return NextResponse.json(res);
  } catch (e) {
    const failed = failedOf(e);
    // บันทึกแถวใหม่ไม่ได้ (เช่น ยังไม่ได้ตั้ง token): คืนแถวเดิมให้กดใหม่ได้
    if (failed) await finishFailedSend(id, false); else await releaseFailedSend(id);
    const msg = e instanceof LineQuotaError ? "ส่งไม่ได้: โควตา LINE เดือนนี้หมด" : e instanceof Error ? e.message : "ส่งไม่สำเร็จ";
    return NextResponse.json({ error: msg, failed }, { status: e instanceof LineQuotaError ? 429 : 502 });
  }
}
