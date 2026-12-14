import { NextResponse } from "next/server";
import { denySensitiveChat, requireStaff } from "@/lib/auth";
import { staffMayRename } from "@/lib/patient-name";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { LANGUAGE_NAME } from "@/lib/translate-names";

export const runtime = "nodejs";

/**
 * เจ้าหน้าที่ตั้งชื่อลูกค้าเอง (name_source = staff) แล้วล็อกไว้ไม่ให้ชื่อจาก LINE/Facebook เขียนทับ
 * ผูก HN แล้วชื่อมาจาก HIS และล็อก ต้องให้แอดมินยกเลิกการผูกก่อน
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { canViewSensitive, error } = await requireStaff();
  if (error) return error;
  const { id } = await params;
  const denied = await denySensitiveChat(id, canViewSensitive);
  if (denied) return denied;

  const b = (await req.json().catch(() => ({}))) as { displayName?: unknown; language?: unknown };

  // เจ้าหน้าที่เลือกภาษาของลูกค้าเอง: ล็อกไว้ ข้อความลูกค้าภาษาอื่นจะไม่เปลี่ยนภาษานี้
  if (b.language !== undefined) {
    const language = typeof b.language === "string" ? b.language : "";
    if (!LANGUAGE_NAME[language]) return NextResponse.json({ error: "ไม่รู้จักภาษานี้" }, { status: 400 });
    const db = supabaseAdmin();
    const { data: conv } = await db.from("conversations").select("contact_id").eq("id", id).maybeSingle();
    if (!conv) return NextResponse.json({ error: "ไม่พบแชทนี้" }, { status: 404 });
    const { error: upErr } = await db.from("contacts").update({ language, language_locked: true }).eq("id", conv.contact_id as string);
    if (upErr) {
      console.error("set contact language failed", upErr.code);
      return NextResponse.json({ error: "เปลี่ยนภาษาไม่สำเร็จ" }, { status: 500 });
    }
    return NextResponse.json({ language });
  }
  const name = typeof b.displayName === "string" ? b.displayName.replace(/\s+/g, " ").trim() : "";
  if (!name || [...name].length > 80) return NextResponse.json({ error: "ชื่อต้องยาว 1–80 ตัวอักษร" }, { status: 400 });

  const db = supabaseAdmin();
  const { data: conv } = await db.from("conversations").select("contact_id").eq("id", id).maybeSingle();
  if (!conv) return NextResponse.json({ error: "ไม่พบแชทนี้" }, { status: 404 });
  const { data: current } = await db.from("contacts").select("hn").eq("id", conv.contact_id as string).maybeSingle();
  if (!staffMayRename(current)) {
    return NextResponse.json({ error: "แชทนี้ผูก HN แล้ว ชื่อมาจาก HIS แก้ไม่ได้ ต้องยกเลิกการผูกก่อน" }, { status: 409 });
  }
  const { error: upErr } = await db.from("contacts").update({ display_name: name, name_locked: true, name_source: "staff" })
    .eq("id", conv.contact_id as string);
  if (upErr) {
    console.error("rename contact failed", upErr.code);
    return NextResponse.json({ error: "แก้ชื่อไม่สำเร็จ" }, { status: 500 });
  }
  return NextResponse.json({ displayName: name });
}
