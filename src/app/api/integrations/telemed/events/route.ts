import { NextResponse } from "next/server";
import { logSystemError } from "@/lib/health";
import { handleTelemedEvent } from "@/lib/telemed";
import { isFromTelemed, telemedUrl } from "@/lib/telemed-client";
import { parseTelemedEvent } from "@/lib/telemed-rules";

export const runtime = "nodejs";
export const maxDuration = 60;

/** telemed เรียกตรง (รหัสลับร่วม) · ตอบ 5xx = telemed ส่งซ้ำให้เอง */
export async function POST(req: Request) {
  if (!isFromTelemed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = parseTelemedEvent(await req.json().catch(() => null), telemedUrl());
  if (!parsed) return NextResponse.json({ error: "bad payload" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, result: await handleTelemedEvent(parsed.event, parsed.appointment) });
  } catch (e) {
    await logSystemError("telemed:events", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
