import { NextResponse } from "next/server";
import { logSystemError } from "@/lib/health";
import { runMedReminders } from "@/lib/med-reminders";

export const runtime = "nodejs";
export const maxDuration = 60;

/** pg_cron เรียกทุก 5 นาที ส่งเตือนยามื้อที่ถึงเวลา (ปิดสวิตช์ในตั้งค่า = ไม่ส่ง) */
async function handle(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const r = await runMedReminders();
    if (r.failed) await logSystemError("cron:med-reminders", new Error(`ส่งเตือนกินยาไม่สำเร็จ ${r.failed} บัญชี`));
    return NextResponse.json(r);
  } catch (e) {
    await logSystemError("cron:med-reminders", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
