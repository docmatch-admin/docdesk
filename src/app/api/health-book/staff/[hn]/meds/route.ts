import { after, NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { draftDrugLabel } from "@/lib/drug-label-store";
import { HbStaffError } from "@/lib/health-book-staff";
import { saveVisitMeds, searchDrugs, visitMeds } from "@/lib/visit-med-edit";

export const runtime = "nodejs";
const fail = (e: unknown) => e instanceof HbStaffError
  ? NextResponse.json({ error: e.message }, { status: e.status })
  : NextResponse.json({ error: "ทำรายการไม่สำเร็จ" }, { status: 500 });

/** ?vn= ยาของ visit สำหรับหน้าต่างแก้ยา · ?q= ค้นยาที่คลินิกมี */
export async function GET(req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const { hn } = await params;
  const u = new URL(req.url).searchParams;
  try {
    return NextResponse.json(u.has("q") ? { drugs: await searchDrugs(u.get("q")) } : await visitMeds(hn, u.get("vn")), { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return fail(e); }
}

/** บันทึกการแก้ยาของ visit: { vn, items, doctorOk } */
export async function POST(req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { user, error } = await requireAppointmentStaff();
  if (error) return error;
  const { hn } = await params;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  try {
    const out = await saveVisitMeds(user.id, hn, b);
    // ยาที่เพิ่งเพิ่ม/เปลี่ยน: ร่างข้อมูลฉลากไว้ก่อน พอเปิดพิมพ์ไม่ต้องรอ AI
    const icodes = (Array.isArray(b.items) ? b.items : []).map((x) => (x as { icode?: unknown } | null)?.icode).filter((x): x is string => typeof x === "string");
    after(() => Promise.all(icodes.map((i) => draftDrugLabel(i).catch(() => undefined))).then(() => undefined));
    return NextResponse.json({ ok: true, ...out });
  } catch (e) { return fail(e); }
}
