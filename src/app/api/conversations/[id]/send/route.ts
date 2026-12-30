import { NextResponse } from "next/server";
import { LineQuotaError } from "@/lib/channels/line-log";
import { denyChatSend, requireStaff } from "@/lib/auth";
import { isStillBookable } from "@/lib/booking-rules";
import { cancelBooking, loadBusinessHours } from "@/lib/booking-store";
import { isUuid } from "@/lib/outbox";
import { loadSendTarget, sendReply } from "@/lib/pipeline";
import { failedOf } from "@/lib/send-log";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { SuggestionOption } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t0 = Date.now();
  const { id } = await params;
  const body = ((await req.json().catch(() => null)) ?? {}) as {
    messageId?: unknown; text?: string; suggestionId?: string | null; chosenIndex?: number | null; skipTranslate?: boolean; cancelBookingId?: string | null;
  };
  const messageId = isUuid(body.messageId) ? body.messageId : undefined;
  // ถามพร้อมกัน แต่ใช้ผลหลังผ่านสิทธิ์ครบเท่านั้น (ล็อกอิน → แชทลับ → แชทนำเข้า)
  const [staff, target, saved] = await Promise.all([
    requireStaff(),
    loadSendTarget(id).catch((e) => { console.error("send target failed", e); return undefined; }),
    messageId ? supabaseAdmin().from("messages").select("id").eq("id", messageId).maybeSingle() : null,
  ]);
  if (staff.error) return staff.error;
  if (target === undefined) return NextResponse.json({ error: "โหลดแชทไม่สำเร็จ ยังไม่ได้ส่ง ลองใหม่อีกครั้ง" }, { status: 503 });
  if (!target) return NextResponse.json({ error: "ไม่พบแชทนี้" }, { status: 404 });
  const denied = denyChatSend(target, staff.canViewSensitive);
  if (denied) return denied;
  const authMs = Date.now() - t0;
  if (body.messageId != null && !messageId) return NextResponse.json({ error: "รหัสข้อความไม่ถูกต้อง" }, { status: 400 });
  // คำขอเดิมมาซ้ำ (เบราว์เซอร์ส่งใหม่เอง): ลูกค้าได้รับแล้ว ไม่ส่งอีก
  if (saved?.data) return NextResponse.json({ error: "ข้อความนี้ส่งไปแล้ว", code: "duplicate" }, { status: 409 });
  if (typeof body.text !== "string" || !body.text.trim()) return NextResponse.json({ error: "ข้อความว่าง" }, { status: 400 });

  // คำแนะนำอาจค้างไว้นาน เวลานัดในนั้นอาจผ่านไปแล้วตอนกดส่ง
  if (body.suggestionId && body.chosenIndex != null) {
    const { data } = await supabaseAdmin().from("suggestions").select("options").eq("id", body.suggestionId).maybeSingle();
    const booking = ((data?.options ?? []) as SuggestionOption[])[body.chosenIndex]?.booking;
    if (booking?.action === "confirm" && !isStillBookable(booking.date as string, booking.time as string, await loadBusinessHours(), Date.now())) {
      return NextResponse.json({ error: "เวลานัดนี้ใช้ไม่ได้แล้ว กด แนะนำใหม่" }, { status: 409 });
    }
  }

  try {
    const res = await sendReply({
      conversationId: id,
      textTh: body.text.trim(),
      senderType: "staff",
      senderId: staff.user.id,
      messageId,
      target,
      authMs,
      suggestionId: body.suggestionId ?? null,
      chosenIndex: body.chosenIndex ?? null,
      skipTranslate: !!body.skipTranslate,
      skipLearn: !!body.cancelBookingId,
    });
    // ลูกค้าได้ข้อความขอเลื่อนแล้วจึงยกเลิกนัด
    let warning: string | undefined;
    if (body.cancelBookingId) {
      // ข้อความถึงลูกค้าแล้ว: ห้ามตอบว่าส่งไม่สำเร็จ ไม่งั้นจะถูกส่งซ้ำ
      try { await cancelBooking(body.cancelBookingId, id); }
      catch (e) { console.error("cancel booking after send failed", e); warning = "ส่งข้อความแล้ว แต่ยกเลิกนัดไม่สำเร็จ กรุณายกเลิกนัดเอง"; }
    }
    return NextResponse.json({ ...res, warning });
  } catch (e) {
    // failed = ข้อความที่บันทึกไว้ (แสดงป้ายแดง + ปุ่มส่งอีกครั้ง) · null = ยังไม่ได้รัน migration 077
    const failed = failedOf(e);
    if (e instanceof LineQuotaError) return NextResponse.json({ error: "ส่งไม่ได้: โควตา LINE เดือนนี้หมด", code: "line_quota", failed }, { status: 429 });
    console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "ส่งไม่สำเร็จ", failed }, { status: 502 });
  }
}
