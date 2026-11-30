import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/** แอดมินกด "ไม่ใช่": ไม่แนะนำผูกแชทกับ HN ในใบเสร็จของมัดจำนี้อีก (ใบเสร็จใหม่ที่หักมัดจำนี้จะแนะนำใหม่) */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin();
  if (error) return error;
  const { id } = await params;
  const { data, error: dbErr } = await supabaseAdmin().from("deposits").update({ link_dismissed: true }).eq("id", id).select("id").maybeSingle();
  if (dbErr) return NextResponse.json({ error: "บันทึกไม่สำเร็จ" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "ไม่พบใบรับมัดจำ" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
