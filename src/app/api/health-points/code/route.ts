import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { checkCode, PointsError, releaseCode, useCode } from "@/lib/health-points";

export const runtime = "nodejs";

const CORS = {
  "Access-Control-Allow-Origin": process.env.RECEIPT_APP_ORIGIN || "https://happiwell-issue-receipt.vercel.app",
  "Access-Control-Allow-Headers": "content-type, x-docdesk-token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store",
};

/** ระบบใบเสร็จ: header x-docdesk-token = POINTS_API_TOKEN · ไม่ได้ตั้ง ใช้รหัสเดียวกับ API มัดจำ (DEPOSIT_API_TOKEN) · ไม่มีทั้งคู่ = ปิด */
function deny(req: Request): NextResponse | null {
  const want = process.env.POINTS_API_TOKEN || process.env.DEPOSIT_API_TOKEN || "";
  if (want.length < 24) return NextResponse.json({ error: "points api disabled" }, { status: 503, headers: CORS });
  const a = Buffer.from(req.headers.get("x-docdesk-token") ?? ""), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b) ? null : NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS });
}
const fail = (e: unknown) => e instanceof PointsError
  ? NextResponse.json({ error: e.message }, { status: e.status, headers: CORS })
  : NextResponse.json({ error: "ทำรายการไม่สำเร็จ" }, { status: 500, headers: CORS });

export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }

/** ?code=XXXXXX → ส่วนลดเท่าไหร่ ใช้ได้ไหม */
export async function GET(req: Request) {
  const d = deny(req); if (d) return d;
  try { return NextResponse.json(await checkCode(new URL(req.url).searchParams.get("code")), { headers: CORS }); } catch (e) { return fail(e); }
}

/** {action: "use"|"release", code, receipt} */
export async function POST(req: Request) {
  const d = deny(req); if (d) return d;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400, headers: CORS });
  try {
    if (b.action === "use") return NextResponse.json(await useCode(b.code, b.receipt), { headers: CORS });
    if (b.action === "release") return NextResponse.json(await releaseCode(b.code, b.receipt), { headers: CORS });
    return NextResponse.json({ error: "ไม่รู้จักคำสั่งนี้" }, { status: 400, headers: CORS });
  } catch (e) { return fail(e); }
}
