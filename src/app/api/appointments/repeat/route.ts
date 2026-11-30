import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { markRepeatHandled, repeatCandidates, repeatSuggestionFor } from "@/lib/appointment-repeat-store";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "no-store" };

/** ?for=<id> = ข้อเสนอนัดซ้ำของนัดนี้ (ปุ่มนัดซ้ำ) · ไม่ใส่ = คนไข้ที่มาแล้ววันนี้และควรถามนัดครั้งต่อไป (popup) */
export async function GET(req: Request) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const id = new URL(req.url).searchParams.get("for");
  if (id) return NextResponse.json({ suggestion: await repeatSuggestionFor(id) }, { headers: NO_STORE });
  return NextResponse.json({ candidates: await repeatCandidates() }, { headers: NO_STORE });
}

/** { id, outcome: "booked" | "none" } */
export async function POST(req: Request) {
  const { user, error } = await requireAppointmentStaff();
  if (error) return error;
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; outcome?: unknown };
  if (typeof b.id !== "string" || (b.outcome !== "booked" && b.outcome !== "none")) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await markRepeatHandled(b.id, user.id, b.outcome);
  return NextResponse.json({ ok: true });
}
