import { after, NextResponse } from "next/server";
import { draftDrugLabel } from "@/lib/drug-label-store";
import { requireAppointmentStaff } from "@/lib/auth";
import { addStaffMed, closeAsk, HbStaffError, markNoMeds, patientBook, recordVisitMed, reopenVisit, saveStaffHeight, saveStaffVaccine, markNoVaccines, reopenVaccines, updateStaffMed } from "@/lib/health-book-staff";

export const runtime = "nodejs";

const fail = (e: unknown) => e instanceof HbStaffError
  ? NextResponse.json({ error: e.message }, { status: e.status })
  : NextResponse.json({ error: "ทำรายการไม่สำเร็จ" }, { status: 500 });

/** สมุดของคนไข้ตาม HN */
export async function GET(_req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const { hn } = await params;
  try {
    return NextResponse.json(await patientBook(hn), { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return fail(e); }
}

/**
 * action: recordMed (ยาจาก visit ทีละรายการ · last=true ปิดงาน visit) · noMeds · reopen · addMed · updateMed · vaccine
 * ไม่ส่งข้อความ LINE · คืนสมุดทั้งเล่มหลังแก้ (หน้าเว็บวาดใหม่ทีเดียว)
 */
export async function POST(req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { user, error } = await requireAppointmentStaff();
  if (error) return error;
  const { hn } = await params;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  try {
    switch (b.action) {
      case "recordMed":
        await recordVisitMed(user.id, hn, b);
        // ร่างข้อมูลฉลากยาไว้ก่อนเลย (ยาที่ยังไม่มี) พอกดพิมพ์ฉลากไม่ต้องรอ AI · ไม่ถ่วงการบันทึก
        if (typeof b.icode === "string") { const icode = b.icode; after(() => draftDrugLabel(icode).then(() => undefined).catch(() => undefined)); }
        break;
      case "noMeds": await markNoMeds(user.id, hn, b.vn); break;
      case "reopen": await reopenVisit(hn, b.vn); break;
      case "addMed": await addStaffMed(user.id, hn, b); break;
      case "updateMed": await updateStaffMed(user.id, hn, b); break;
      case "height": await saveStaffHeight(user.id, hn, b); break;
      case "vaccine": await saveStaffVaccine(user.id, hn, b); break;
      case "closeAsk": await closeAsk(user.id, hn, b.id); break;
      case "noVaccines": await markNoVaccines(user.id, hn, b.vn); break;
      case "reopenVaccines": await reopenVaccines(hn, b.vn); break;
      default: return NextResponse.json({ error: "ไม่รู้จักคำสั่งนี้" }, { status: 400 });
    }
    return NextResponse.json(await patientBook(hn));
  } catch (e) { return fail(e); }
}
