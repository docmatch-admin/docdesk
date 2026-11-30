import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { DepositError, refundDeposit } from "@/lib/deposit-store";

export const runtime = "nodejs";

/** คืนเงิน (admin เท่านั้น) { reason } */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const { id } = await params;
  const b = (await req.json().catch(() => ({}))) as { reason?: unknown };
  try {
    await refundDeposit(id, user.id, typeof b.reason === "string" ? b.reason : "");
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof DepositError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
