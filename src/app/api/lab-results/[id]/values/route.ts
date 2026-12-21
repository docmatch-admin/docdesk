import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import {
  addLabValue, approveLabValues, deleteLabValue, editLabValue, extractLabValues, hideLabValues, LabValuesError, releaseDoctorHold, staffLabValues, type ValueInput,
} from "@/lib/lab-values-store";

export const runtime = "nodejs";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

function fail(e: unknown) {
  if (e instanceof LabValuesError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("lab-values", e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง" }, { status: 500 });
}
const body = async (req: Request) => ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

/** ค่าผลแล็บที่อ่านจาก PDF (เจ้าหน้าที่ดู/แก้ไข) */
export async function GET(_req: Request, { params }: Ctx) {
  const { error } = await requireStaff();
  if (error) return error;
  try { return NextResponse.json(await staffLabValues((await params).id)); } catch (e) { return fail(e); }
}

/** action: add | edit | delete | approve | hide | reread */
export async function POST(req: Request, { params }: Ctx) {
  const { user, error } = await requireStaff();
  if (error) return error;
  const { id } = await params;
  const b = await body(req);
  try {
    switch (b.action) {
      case "add": return NextResponse.json(await addLabValue(user.id, id, b as ValueInput));
      case "edit": return NextResponse.json(await editLabValue(user.id, id, String(b.valueId ?? ""), b as ValueInput));
      case "delete": return NextResponse.json(await deleteLabValue(id, String(b.valueId ?? "")));
      case "approve": return NextResponse.json(await approveLabValues(id));
      case "hide": return NextResponse.json(await hideLabValues(id));
      case "release": return NextResponse.json(await releaseDoctorHold(id, user.id));
      case "reread": { await extractLabValues(id); return NextResponse.json(await staffLabValues(id)); }
      default: return NextResponse.json({ error: "ไม่รู้จักคำสั่ง" }, { status: 400 });
    }
  } catch (e) { return fail(e); }
}
