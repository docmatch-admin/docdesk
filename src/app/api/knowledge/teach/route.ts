import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dismissGap, listGaps } from "@/lib/teach-gaps";
import { answerAsCustomer } from "@/lib/suggest";
import { MAX_TEACH_CHARS, TEACH_ERRORS, type TeachProposal } from "@/lib/teach-rules";
import { listTeachings, proposeTeaching, revertTeaching, saveTeaching, type TeachTurn } from "@/lib/teach-store";

export const runtime = "nodejs";
export const maxDuration = 60;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** ประวัติการสอน ทีละ 10 รายการ */
export async function GET(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  if (new URL(req.url).searchParams.get("view") === "gaps") {
    return NextResponse.json({ gaps: await listGaps() }, { headers: { "Cache-Control": "no-store" } });
  }
  const page = Math.max(0, Math.trunc(Number(new URL(req.url).searchParams.get("page"))) || 0);
  try {
    return NextResponse.json(await listTeachings(page), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("list teachings (migration 096?)", e instanceof Error ? e.message : e);
    return bad("โหลดประวัติไม่สำเร็จ", 500);
  }
}

/** action: propose = แปลงเป็นข้อเสนอ · ask = ลองถามแบบลูกค้า · save = ยืนยันบันทึก · revert = ย้อนกลับ */
export async function POST(req: Request) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const b = (await req.json().catch(() => ({}))) as { action?: string; text?: unknown; history?: unknown; proposal?: unknown; id?: unknown };
  try {
    if (b.action === "propose" || b.action === "ask") {
      const text = typeof b.text === "string" ? b.text.trim() : "";
      if (!text) return bad(TEACH_ERRORS.empty);
      if (text.length > MAX_TEACH_CHARS) return bad(TEACH_ERRORS.long);
      if (b.action === "ask") return NextResponse.json(await answerAsCustomer(text));
      const history = (Array.isArray(b.history) ? b.history : [])
        .filter((t): t is TeachTurn => !!t && typeof t.text === "string" && (t.role === "admin" || t.role === "ai"));
      return NextResponse.json(await proposeTeaching(text, history));
    }
    if (b.action === "save" && b.proposal && typeof b.proposal === "object") {
      const r = await saveTeaching(b.proposal as Partial<TeachProposal>, user.id);
      return r.ok ? NextResponse.json(r) : bad(r.error, r.status);
    }
    if (b.action === "revert" && typeof b.id === "string") {
      const r = await revertTeaching(b.id, user.id);
      return r.ok ? NextResponse.json(r) : bad(r.error, r.status);
    }
    if (b.action === "dismiss_gap" && typeof b.id === "string") {
      await dismissGap(b.id);
      return NextResponse.json({ ok: true });
    }
    return bad("bad request");
  } catch (e) {
    console.error("teach failed", e instanceof Error ? e.message : e);
    return bad("AI ยังตอบไม่ได้ ลองใหม่อีกครั้ง", 502);
  }
}
