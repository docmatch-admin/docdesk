import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { saveLook } from "@/lib/drug-looks";
import { draftDrugLabel, LabelError, labelSheet, logLabelPrint, saveDrugLabel } from "@/lib/drug-label-store";

export const runtime = "nodejs";

const fail = (e: unknown) => e instanceof LabelError
  ? NextResponse.json({ error: e.message }, { status: e.status })
  : NextResponse.json({ error: "ทำรายการไม่สำเร็จ" }, { status: 500 });

/** ฉลากยา: ?vn= ทั้ง visit · ?ids=a,b ยาที่เลือกจาก "ยาในสมุด" · ไม่รอ AI: ยาที่ยังไม่มีข้อมูลฉลากได้ status "drafting" */
export async function GET(req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const { hn } = await params;
  const u = new URL(req.url);
  const vn = u.searchParams.get("vn");
  const ids = u.searchParams.get("ids");
  try {
    const sheet = await labelSheet(hn, vn ? { vn } : { ids: (ids ?? "").split(",").filter(Boolean) });
    return NextResponse.json(sheet, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return fail(e); }
}

/** action: draft (AI ร่างฉลาก 1 ยา · มีอยู่แล้วคืนของเดิม) · save (แก้ข้อมูลฉลากรายยา · confirm=true ยืนยันข้อมูลที่ AI ร่าง) · printed (บันทึกว่าพิมพ์แล้ว + EXP ล่าสุด) */
export async function POST(req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { user, error } = await requireAppointmentStaff();
  if (error) return error;
  const { hn } = await params;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  try {
    if (b.action === "draft") return NextResponse.json(await draftDrugLabel(b.icode));
    if (b.action === "save") {
      const fields = (b.fields && typeof b.fields === "object" ? b.fields : {}) as Record<string, unknown>;
      return NextResponse.json({ info: await saveDrugLabel(user.id, b.icode, fields, b.confirm === true) });
    }
    if (b.action === "look") {
      if (typeof b.icode !== "string" || !/^[\w-]{1,20}$/.test(b.icode)) return NextResponse.json({ error: "ไม่พบยานี้" }, { status: 400 });
      return NextResponse.json({ look: await saveLook(b.icode, b.day, b.look ?? null, user.id) });
    }
    if (b.action === "printed") {
      await logLabelPrint(user.id, hn, b);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "ไม่รู้จักคำสั่งนี้" }, { status: 400 });
  } catch (e) { return fail(e); }
}
