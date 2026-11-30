import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { DepositError, moveDeposit } from "@/lib/deposit-store";

export const runtime = "nodejs";

/** โยกไปนัดใหม่ { appoint_date, service? } */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireStaff();
  if (error) return error;
  const { id } = await params;
  try {
    await moveDeposit(id, user.id, (await req.json().catch(() => ({}))) as Record<string, unknown>);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof DepositError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
