import { NextResponse } from "next/server";
import { pushPendingBookings } from "@/lib/booking-store";
import { syncDrugMaster } from "@/lib/drug-master";
import { touchHeartbeat } from "@/lib/health";
import { purgeExpiredMedia, purgeStaleUploads } from "@/lib/media-store";
import { autoCloseQuietChats, runFallback } from "@/lib/pipeline";
import { expireKnowledge } from "@/lib/teach-store";
import { syncWebsiteIfDue } from "@/lib/website-sync";

export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // บันทึกก่อนงานอื่น cron ที่รันแต่งานล้มเหลวไม่ได้แปลว่า cron หยุด
  await touchHeartbeat("cron_fallback").catch((e) => console.error("heartbeat failed", e));
  const result = await runFallback();
  // ลบรูปพลาดรอบนี้ไม่เป็นไร รอบหน้าลองใหม่ ต้องไม่กระทบ AI ที่ตอบแทน
  let mediaPurged = 0;
  try {
    mediaPurged = await purgeExpiredMedia();
    await purgeStaleUploads();
  } catch (e) {
    console.error("media purge failed", e);
  }
  let autoClosed = 0;
  try {
    autoClosed = await autoCloseQuietChats();
  } catch (e) {
    console.error("auto close failed", e);
  }
  let pushed = 0;
  try {
    pushed = await pushPendingBookings();
  } catch (e) {
    console.error("booking push failed", e);
  }
  let knowledgeExpired = 0;
  try {
    knowledgeExpired = await expireKnowledge();
  } catch (e) {
    console.error("expire knowledge failed (migration 096?)", e);
  }
  let websiteSynced = false;
  try {
    websiteSynced = await syncWebsiteIfDue();
  } catch (e) {
    console.error("website sync failed", e);
  }
  let drugsSynced: number | null = null;
  try {
    drugsSynced = await syncDrugMaster();
  } catch (e) {
    console.error("drug master sync failed", e instanceof Error ? e.message : e);
  }
  return NextResponse.json({ ...result, mediaPurged, autoClosed, pushed, knowledgeExpired, websiteSynced, drugsSynced });
}

export const GET = handle;
export const POST = handle;
