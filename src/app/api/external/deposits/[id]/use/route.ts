import { NextResponse } from "next/server";
import { CORS, denyExternal } from "@/lib/deposit-api-auth";
import { DepositError, markDepositUsed } from "@/lib/deposit-store";

export const runtime = "nodejs";
export const OPTIONS = () => new NextResponse(null, { status: 204, headers: CORS });

/** { receipt_no, hn?, patient_name? } — หักมัดจำในใบเสร็จนี้ (ใช้ได้ครั้งเดียว) hn/ชื่อ = คนไข้ใน visit ของใบเสร็จ */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = denyExternal(req);
  if (denied) return new NextResponse(denied.body, { status: denied.status, headers: CORS });
  const { id } = await params;
  const b = (await req.json().catch(() => ({}))) as { receipt_no?: unknown; hn?: unknown; patient_name?: unknown };
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  try {
    const r = await markDepositUsed(id, typeof b.receipt_no === "string" ? b.receipt_no : "", { hn: str(b.hn), name: str(b.patient_name) });
    return NextResponse.json({ ok: true, deposit: r ?? null }, { headers: CORS });
  } catch (e) {
    if (e instanceof DepositError) return NextResponse.json({ error: e.message }, { status: e.status, headers: CORS });
    throw e;
  }
}
