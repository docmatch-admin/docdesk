import { NextResponse } from "next/server";
import { CORS, denyExternal } from "@/lib/deposit-api-auth";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const OPTIONS = () => new NextResponse(null, { status: 204, headers: CORS });

const COLS = "id, receipt_no, hn, customer_name, phone, service, appoint_date, amount, paid_at, payer_name, bank, slip_ref, note, status, used_at, used_receipt_no, refunded_at, refund_reason, refunded_by, issued_by, created_at, updated_at";

/**
 * ระบบใบเสร็จดึงสำเนามัดจำทั้งหมด (ทุกสถานะ) ที่เปลี่ยนตั้งแต่ ?since=ISO (ไม่ส่ง = ทั้งหมด)
 * เรียงตาม updated_at เก่า→ใหม่ ทีละไม่เกิน limit (สูงสุด 500) ฝั่งผู้รับ upsert ตาม id แล้วเลื่อน since เอง
 */
export async function GET(req: Request) {
  const denied = denyExternal(req);
  if (denied) return new NextResponse(denied.body, { status: denied.status, headers: CORS });
  const u = new URL(req.url).searchParams;
  const since = u.get("since");
  const limit = Math.min(Math.max(Number(u.get("limit")) || 500, 1), 500);
  const db = supabaseAdmin();
  let q = db.from("deposits").select(COLS).order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(limit);
  if (since && !Number.isNaN(Date.parse(since))) q = q.gte("updated_at", new Date(Date.parse(since)).toISOString());
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500, headers: CORS });
  const rows = (data ?? []) as Record<string, unknown>[];
  const ids = [...new Set(rows.flatMap((r) => [r.issued_by, r.refunded_by]).filter((x): x is string => typeof x === "string"))];
  const names: Record<string, string> = {};
  if (ids.length) {
    const { data: st } = await db.from("staff").select("id, display_name").in("id", ids);
    for (const s of (st ?? []) as { id: string; display_name: string }[]) names[s.id] = s.display_name;
  }
  const deposits = rows.map(({ issued_by, refunded_by, ...r }) => ({
    ...r,
    amount: Number(r.amount),
    issued_by_name: typeof issued_by === "string" ? names[issued_by] ?? null : null,
    refunded_by_name: typeof refunded_by === "string" ? names[refunded_by] ?? null : null,
  }));
  return NextResponse.json({ deposits, more: rows.length === limit, now: new Date().toISOString() }, { headers: CORS });
}
