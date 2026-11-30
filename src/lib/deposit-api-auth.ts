import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

/** API ให้ระบบใบเสร็จเรียก: ต้องส่ง header x-docdesk-token = DEPOSIT_API_TOKEN (ยังไม่ตั้ง = ปิด API) */
export function denyExternal(req: Request): NextResponse | null {
  const want = process.env.DEPOSIT_API_TOKEN ?? "";
  const got = req.headers.get("x-docdesk-token") ?? "";
  if (want.length < 24) return NextResponse.json({ error: "deposit api disabled" }, { status: 503 });
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b) ? null : NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

/** ระบบใบเสร็จเป็นหน้าเว็บอีกโดเมน เรียกตรงจากเบราว์เซอร์ */
export const CORS = {
  "Access-Control-Allow-Origin": process.env.RECEIPT_APP_ORIGIN || "https://happiwell-issue-receipt.vercel.app",
  "Access-Control-Allow-Headers": "content-type, x-docdesk-token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store",
};
