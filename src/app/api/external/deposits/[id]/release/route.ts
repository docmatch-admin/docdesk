import { NextResponse } from "next/server";
import { CORS, denyExternal } from "@/lib/deposit-api-auth";
import { DepositError, releaseDeposit } from "@/lib/deposit-store";

export const runtime = "nodejs";
export const OPTIONS = () => new NextResponse(null, { status: 204, headers: CORS });

/** { receipt_no } — ใบเสร็จถูกยกเลิก คืนมัดจำเป็นค้างอยู่ */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = denyExternal(req);
  if (denied) return new NextResponse(denied.body, { status: denied.status, headers: CORS });
  const { id } = await params;
  const b = (await req.json().catch(() => ({}))) as { receipt_no?: unknown };
  try {
    const r = await releaseDeposit(id, typeof b.receipt_no === "string" ? b.receipt_no : "");
    return NextResponse.json({ ok: true, deposit: r ?? null }, { headers: CORS });
  } catch (e) {
    if (e instanceof DepositError) return NextResponse.json({ error: e.message }, { status: e.status, headers: CORS });
    throw e;
  }
}
