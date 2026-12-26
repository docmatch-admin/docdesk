import { NextResponse } from "next/server";
import { RxError, captureRx, deviceOf } from "@/lib/rx-capture";
import { autoRecordVisits } from "@/lib/health-book-staff";

export const runtime = "nodejs";

/** ส่วนขยายเบราว์เซอร์บนเครื่องหมอ (EHP CiS) เรียกตรง · ยืนยันด้วยรหัสเครื่อง ไม่ใช้ login เจ้าหน้าที่ */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store",
};
export const OPTIONS = () => new NextResponse(null, { status: 204, headers: CORS });
const fail = (e: unknown) => {
  if (e instanceof RxError) return NextResponse.json({ error: e.message }, { status: e.status, headers: CORS });
  console.error("rx capture failed", e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "บันทึกไม่สำเร็จ" }, { status: 500, headers: CORS });
};

/** ทดสอบรหัสเครื่อง (ปุ่ม "ทดสอบ" ในส่วนขยาย) */
export async function GET(req: Request) {
  try {
    const d = await deviceOf(req);
    return NextResponse.json({ ok: true, device: d.name }, { headers: CORS });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const d = await deviceOf(req);
    const body = await req.json().catch(() => null);
    const r = await captureRx(d.id, body);
    // ลงยาเข้าสมุดให้เองทันที (หมอแก้ทีหลัง = แก้ตาม) · ไม่สำเร็จก็ยังรับวิธีใช้ไว้แล้ว เปิดหน้าสมุดจะลองใหม่
    await autoRecordVisits(r.hn).catch((e) => console.error("auto record failed", e instanceof Error ? e.message : e));
    return NextResponse.json({ ok: true, saved: r.saved }, { headers: CORS });
  } catch (e) { return fail(e); }
}
