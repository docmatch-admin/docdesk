import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { depositPublicUrl, getDeposit } from "@/lib/deposit-store";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireStaff();
  if (error) return error;
  const { id } = await params;
  const r = await getDeposit(id);
  if (!r) return NextResponse.json({ error: "ไม่พบใบรับมัดจำ" }, { status: 404 });
  const ids = [...new Set([r.deposit.issued_by, r.deposit.refunded_by, ...r.events.map((e) => e.staff_id)].filter(Boolean))] as string[];
  const { data: staff } = ids.length ? await supabaseAdmin().from("staff").select("id, display_name").in("id", ids) : { data: [] };
  return NextResponse.json({ ...r, publicUrl: depositPublicUrl(r.deposit.public_token), staffNames: Object.fromEntries((staff ?? []).map((s) => [s.id, s.display_name])) }, { headers: { "Cache-Control": "no-store" } });
}
