import { NextResponse } from "next/server";
import { requireAppointmentStaff } from "@/lib/auth";
import { normalizeHn } from "@/lib/patient-link-store";
import { subjectOfHn } from "@/lib/health-book-rules";
import { adjustPoints, cancelCode, PointsError, setPointCheck, setPointFlags, staffPoints } from "@/lib/health-points";

export const runtime = "nodejs";

const subjectOf = (raw: string) => { const hn = normalizeHn(decodeURIComponent(raw)); return hn ? subjectOfHn(hn) : null; };
const fail = (e: unknown) => e instanceof PointsError
  ? NextResponse.json({ error: e.message }, { status: e.status })
  : (console.error("staff points", e instanceof Error ? e.message : e), NextResponse.json({ error: "ทำรายการไม่สำเร็จ" }, { status: 500 }));

/** แต้มสุขภาพของคนไข้ (ส่วนในสมุดฝั่งเจ้าหน้าที่) · โหลดแยกจากสมุด ไม่ถ่วงหน้า */
export async function GET(_req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { error } = await requireAppointmentStaff();
  if (error) return error;
  const subject = subjectOf((await params).hn);
  if (!subject) return NextResponse.json({ error: "HN ไม่ถูกต้อง" }, { status: 400 });
  try { return NextResponse.json(await staffPoints(subject), { headers: { "Cache-Control": "no-store" } }); } catch (e) { return fail(e); }
}

/** action: flags {dm, htn} · check {kind: eye|foot, on} · adjust {pts, reason} · cancelCode {code} */
export async function POST(req: Request, { params }: { params: Promise<{ hn: string }> }) {
  const { user, error } = await requireAppointmentStaff();
  if (error) return error;
  const subject = subjectOf((await params).hn);
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!subject || !b) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  try {
    switch (b.action) {
      case "flags": await setPointFlags(subject, user.id, b); break;
      case "check": await setPointCheck(subject, user.id, b.kind, b.on); break;
      case "adjust": await adjustPoints(subject, user.id, b); break;
      case "cancelCode": await cancelCode(b.code); break;
      default: return NextResponse.json({ error: "ไม่รู้จักคำสั่งนี้" }, { status: 400 });
    }
    return NextResponse.json(await staffPoints(subject));
  } catch (e) { return fail(e); }
}
