import { NextResponse } from "next/server";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { RxError, createDevice, listDevices, revokeDevice } from "@/lib/rx-capture";

export const runtime = "nodejs";

/** เครื่องที่ส่งวิธีใช้ยาจาก EHP CiS · ดูได้ทุกคน เพิ่ม/ยกเลิกได้เฉพาะ admin */
const fail = (e: unknown) => (e instanceof RxError ? NextResponse.json({ error: e.message }, { status: e.status }) : NextResponse.json({ error: "ไม่สำเร็จ" }, { status: 500 }));

export async function GET() {
  const { error } = await requireStaff();
  if (error) return error;
  return NextResponse.json({ devices: await listDevices() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const { error, user } = await requireAdmin();
  if (error) return error;
  const b = (await req.json().catch(() => null)) as { name?: unknown } | null;
  try { return NextResponse.json(await createDevice(b?.name, user?.id ?? null)); } catch (e) { return fail(e); }
}

export async function DELETE(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  try { await revokeDevice(new URL(req.url).searchParams.get("id")); return NextResponse.json({ ok: true }); } catch (e) { return fail(e); }
}
