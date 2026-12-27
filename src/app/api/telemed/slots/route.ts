import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { telemedDates, TelemedError, telemedSlots } from "@/lib/telemed-client";
import { isUuid } from "@/lib/telemed-rules";

export const runtime = "nodejs";

/** ?doctor= → วันที่จองได้ 14 วัน · ?doctor=&date=YYYY-MM-DD → ช่องเวลาของวันนั้น */
export async function GET(req: Request) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const q = new URL(req.url).searchParams;
  const doctor = q.get("doctor"), date = q.get("date");
  if (!isUuid(doctor) || (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date))) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  try {
    return NextResponse.json(date ? { slots: await telemedSlots(doctor, date) } : { dates: await telemedDates(doctor) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof TelemedError ? e.message : "โหลดเวลาว่างไม่สำเร็จ" }, { status: 502 });
  }
}
