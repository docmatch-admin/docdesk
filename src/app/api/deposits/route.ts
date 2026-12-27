import { NextResponse } from "next/server";
import { denyArchivedChat, denySensitiveChat, requireStaff } from "@/lib/auth";
import { createDeposit, DepositError, depositTotals, listDeposits, parseDepositInput } from "@/lib/deposit-store";
import type { DepositStatus } from "@/lib/deposit-rules";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "no-store" };
const STATUSES = ["open", "used", "refunded", "overdue", "all"];

/** ?status=open|overdue|used|refunded|all &q= &page= &conversation= · ?counts=1 = จำนวนที่เลยวันนัด (badge ที่เมนู) */
export async function GET(req: Request) {
  const { canViewSensitive, error } = await requireStaff();
  if (error) return error;
  const u = new URL(req.url).searchParams;
  if (u.has("counts")) return NextResponse.json({ overdue: (await depositTotals()).overdueCount }, { headers: NO_STORE });
  const conversationId = u.get("conversation") || undefined;
  if (conversationId) {
    const denied = await denySensitiveChat(conversationId, canViewSensitive);
    if (denied) return denied;
  }
  const status = STATUSES.includes(u.get("status") ?? "") ? (u.get("status") as DepositStatus | "overdue" | "all") : "all";
  const [list, totals] = await Promise.all([
    listDeposits({ status, q: u.get("q") ?? "", page: Number(u.get("page")) || 1, conversationId, pageSize: conversationId ? 10 : 20 }),
    conversationId ? Promise.resolve(null) : depositTotals(),
  ]);
  return NextResponse.json({ ...list, totals }, { headers: NO_STORE });
}

/** ออกใบรับมัดจำ { ...ฟอร์ม, conversationId?, slipMessageId?, appointmentId?, bookingId?, send } */
export async function POST(req: Request) {
  const { user, canViewSensitive, error } = await requireStaff();
  if (error) return error;
  const raw = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const conversationId = str(raw.conversationId);
  if (conversationId) {
    const denied = (await denySensitiveChat(conversationId, canViewSensitive)) ?? (raw.send ? await denyArchivedChat(conversationId) : null);
    if (denied) return denied;
  }
  try {
    const r = await createDeposit(parseDepositInput(raw), {
      staffId: user.id, conversationId, slipMessageId: str(raw.slipMessageId), appointmentId: str(raw.appointmentId), bookingId: str(raw.bookingId), send: !!raw.send,
    });
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof DepositError) return NextResponse.json({ error: e.message, existing: e.existing ?? null }, { status: e.status });
    throw e;
  }
}
