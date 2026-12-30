import { NextResponse } from "next/server";
import { denySensitiveChat, requireStaff } from "@/lib/auth";
import { addEkg, deleteEkg, editEkg, ekgOfConversation, ekgPatient, listEkg, sendEkg } from "@/lib/ekg-store";
import { labErrorResponse } from "@/lib/lab-http";

export const runtime = "nodejs";
export const maxDuration = 60;
const noStore = { headers: { "Cache-Control": "no-store" } };

/** ?q=&page= รายการทั้งหมด · ?conversation= ของคนไข้ที่ผูกแชทนี้ · ?patient=<HN> ชื่อคนไข้ (ยืนยันก่อนแนบ) */
export async function GET(req: Request) {
  const { canViewSensitive, error } = await requireStaff();
  if (error) return error;
  const u = new URL(req.url).searchParams;
  try {
    const conv = u.get("conversation");
    if (conv) {
      const denied = await denySensitiveChat(conv, canViewSensitive);
      return denied ?? NextResponse.json({ rows: await ekgOfConversation(conv) }, noStore);
    }
    if (u.has("patient")) return NextResponse.json(await ekgPatient(u.get("patient")), noStore);
    return NextResponse.json(await listEkg({ q: u.get("q") ?? "", page: Number(u.get("page") ?? 1), size: Number(u.get("size") ?? 0) }), noStore);
  } catch (e) { return labErrorResponse(e, "ekg:get"); }
}

/** action: add | edit | send | delete */
export async function POST(req: Request) {
  const { user, error } = await requireStaff();
  if (error) return error;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    switch (b.action) {
      case "add": return NextResponse.json({ row: await addEkg(user.id, b) });
      case "edit": return NextResponse.json({ row: await editEkg(user.id, b.id, b) });
      case "send": return NextResponse.json(await sendEkg(user.id, b.id));
      case "delete": return NextResponse.json(await deleteEkg(user.id, b.id));
      default: return NextResponse.json({ error: "bad request" }, { status: 400 });
    }
  } catch (e) { return labErrorResponse(e, "ekg:post"); }
}
