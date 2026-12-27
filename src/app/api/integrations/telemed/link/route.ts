import { NextResponse } from "next/server";
import { lineOaMessageUrl } from "@/lib/appointment-rules";
import { loadAppointmentSettings } from "@/lib/appointment-store";
import { logSystemError } from "@/lib/health";
import { ensureAppointment } from "@/lib/telemed";
import { isFromTelemed, telemedUrl } from "@/lib/telemed-client";
import { parseTelemedAppointment } from "@/lib/telemed-rules";

export const runtime = "nodejs";

/** ปุ่ม "รับแจ้งเตือนทาง LINE" ในเทเลเมด: ลิงก์เปิด LINE พร้อมรหัสนัด (ใช้การสแกนใบนัดแบบเดิม) */
export async function POST(req: Request) {
  if (!isFromTelemed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { appointment?: unknown } | null;
  const t = parseTelemedAppointment(body?.appointment, telemedUrl());
  if (!t) return NextResponse.json({ error: "bad payload" }, { status: 400 });
  try {
    const { line_oa_id } = await loadAppointmentSettings();
    const { appointment: a } = await ensureAppointment(t);
    if (!a || !line_oa_id.trim()) return NextResponse.json({ error: "ยังไม่พร้อม" }, { status: 503 });
    return NextResponse.json({ url: lineOaMessageUrl(line_oa_id, a.link_code), linked: !!a.conversation_id });
  } catch (e) {
    await logSystemError("telemed:link", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
