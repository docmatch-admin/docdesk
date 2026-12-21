import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { logSystemError, touchHeartbeat } from "@/lib/health";
import { notifyAfterValues, runLabSync } from "@/lib/lab-results-store";
import { labValuesAutoOn, processPendingLabValues } from "@/lib/lab-values-store";

export const runtime = "nodejs";
export const maxDuration = 60;

/** header x-lab-sync-secret ต้องตรงกับ env LAB_SYNC_SECRET (แยกจาก CRON_SECRET) · ไม่ได้ตั้ง env = ปิด */
function authorized(req: Request): boolean {
  const secret = process.env.LAB_SYNC_SECRET;
  const got = req.headers.get("x-lab-sync-secret");
  if (!secret || !got) return false;
  const a = Buffer.from(got), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Supabase pg_cron + pg_net เรียกทุก 30 นาที 13:00–18:30 น. (Vercel Hobby ทำ cron ถี่ไม่ได้)
 * ดึงผลใหม่/ฉบับแก้จาก Bangkok Medical Lab (อ่านอย่างเดียว) → เก็บ PDF → จับคู่ HN → แจ้งคนไข้ทาง LINE ทันที + แจ้งทีม
 */
async function handle(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await touchHeartbeat("cron_lab_results").catch((e) => console.error("heartbeat failed", e));
  try {
    const result = await runLabSync();
    if (result.skipped === "not_configured") return NextResponse.json({ ...result, error: "ยังไม่ได้ตั้ง BML_USERNAME / BML_PASSWORD" }, { status: 503 });
    // อ่านค่าจาก PDF ของผลที่เพิ่งเข้า (ครั้งละไม่กี่ฉบับ) · พังก็ไม่กระทบการดึงผล
    const values = !(await labValuesAutoOn().catch(() => false)) ? { skipped: "off" } : await processPendingLabValues(3).catch((e) => { console.error("lab values failed", e instanceof Error ? e.message : e); return null; });
    // ผลที่รออ่านค่าก่อนแจ้ง (เพื่อรู้ว่าพบโรคไหม) ส่งหลังอ่านเสร็จ
    const after = await notifyAfterValues().catch((e) => { console.error("lab notify after values failed", e instanceof Error ? e.message : e); return { notified: 0 }; });
    return NextResponse.json({ ...result, values, after });
  } catch (e) {
    console.error("lab sync failed", e instanceof Error ? e.message : e);
    await logSystemError("cron:lab-results", e);
    return NextResponse.json({ error: "ดึงผลแล็บไม่สำเร็จ" }, { status: 502 });
  }
}

export const GET = handle;
export const POST = handle;
