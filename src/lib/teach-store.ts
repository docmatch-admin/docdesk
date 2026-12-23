import { callModel, embed } from "./ai";
import { hasPrice, checkProposal, DEFAULT_CATEGORY, expiryIso, MAX_PROPOSALS, STYLE_CATEGORY, TEACH_ERRORS, teachSystem, type TeachKind, type TeachProposal } from "./teach-rules";
import { scrubPII } from "./pii";
import { supabaseAdmin } from "./supabase/admin";
import { SYMPTOM_GUIDE_CATEGORY } from "./symptom-rules";
import { ARTICLE_CATEGORY, HOME_CATEGORY } from "./website-pages";

export interface TeachTurn { role: "admin" | "ai"; text: string }
export interface TeachReply { reply: string; proposals: TeachProposal[] }
interface KnowledgeRow { id: string; category: string; title: string; content: string; source: string; updated_at: string }

const MAX_TURNS = 8;
const NOT_TAUGHT = [ARTICLE_CATEGORY, HOME_CATEGORY, SYMPTOM_GUIDE_CATEGORY, STYLE_CATEGORY];

/** แปลงสิ่งที่แอดมินพิมพ์เป็นข้อเสนอ ยังไม่บันทึก */
export async function proposeTeaching(text: string, history: TeachTurn[], now = Date.now()): Promise<TeachReply> {
  // ราคาไม่ต้องเสียค่า AI
  if (hasPrice(text)) return { reply: TEACH_ERRORS.price, proposals: [] };
  const db = supabaseAdmin();
  const safe = scrubPII(text);
  const [vec, { data: rows }] = await Promise.all([
    embed(safe),
    db.from("knowledge_items").select("id, category, title, content, source, updated_at").eq("active", true),
  ]);
  const all = (rows ?? []) as KnowledgeRow[];
  const { data: near } = await db.rpc("match_knowledge", { query_embedding: JSON.stringify(vec), match_count: 30 });
  const nearIds = new Set(((near ?? []) as { id: string; category: string }[]).filter((k) => k.category !== ARTICLE_CATEGORY).slice(0, 8).map((k) => k.id));
  const shown = all.filter((k) => nearIds.has(k.id) || (k.source === "manual" && [DEFAULT_CATEGORY, STYLE_CATEGORY].includes(k.category)))
    .filter((k) => k.category !== SYMPTOM_GUIDE_CATEGORY);
  const categories = [...new Set([DEFAULT_CATEGORY, ...all.map((k) => k.category)])].filter((c) => !NOT_TAUGHT.includes(c));

  const talk = history.slice(-MAX_TURNS).map((t) => `${t.role === "admin" ? "แอดมิน" : "AI"}: ${scrubPII(t.text).slice(0, 600)}`).join("\n");
  const user = `## ข้อมูลเดิม
${shown.map((k) => `- [${k.id}] (${k.category})${k.source === "manual" ? "" : " จากเว็บ แก้ที่นี่ไม่ได้"} ${k.title}: ${k.content.slice(0, 600)}`).join("\n") || "(ไม่มี)"}

## บทสนทนาก่อนหน้า
${talk || "(เพิ่งเริ่ม)"}

## แอดมินพิมพ์ตอนนี้
${safe}`;
  const out = await callModel<{ reply?: unknown; items?: unknown }>({ task: "draft", system: teachSystem(now, categories), user, temperature: 0.1 });

  const proposals: TeachProposal[] = [];
  const errors: string[] = [];
  for (const item of (Array.isArray(out.items) ? out.items : []).slice(0, MAX_PROPOSALS) as (Partial<TeachProposal> & { target_id?: unknown })[]) {
    const old = shown.find((k) => k.id === item.target_id);
    const editable = old?.source === "manual" ? old : null;
    // ข้อความที่ส่งให้ AI ถูกตัดที่ 600 ตัวอักษร เขียนทับของที่ยาวกว่านั้นจะทำข้อมูลหาย
    const target = editable && editable.content.length <= 600 ? { id: editable.id, title: editable.title, content: editable.content, updated_at: editable.updated_at } : null;
    const checked = checkProposal({ ...item, category: target ? editable!.category : item.category, target }, now);
    if (!checked.ok) { errors.push(checked.error); continue; }
    const p = checked.proposal;
    if (old && !editable) p.notes.push(`ขัดกับข้อมูลจากเว็บ "${old.title}" ควรแก้ที่หลังบ้านเว็บด้วย`);
    if (editable && !target && !p.expires_on && !p.medical) p.notes.push(`ข้อมูลเดิม "${editable.title}" ยาว ให้แก้เองในแท็บฐานข้อมูล`);
    proposals.push(p);
  }
  const reply = typeof out.reply === "string" ? out.reply.trim().slice(0, 500) : "";
  if (!proposals.length && errors.length) return { reply: errors[0], proposals };
  return { reply: [reply || (proposals.length ? "ตรวจแล้วกดบันทึกได้เลยค่ะ" : "ช่วยบอกเพิ่มอีกนิดได้ไหมคะ"), ...errors].join("\n"), proposals };
}

type Saved = { ok: true; id: string; draft: boolean } | { ok: false; error: string; status: number };
const fail = (error: string, status = 400) => ({ ok: false as const, error, status });
const CHANGED = "ข้อมูลนี้ถูกแก้หลังจากนั้นแล้ว เปิดดูในแท็บฐานข้อมูลก่อน";

interface KnowledgeState { category: string; title: string; content: string; expires_at: string | null; review_status: string; updated_at: string }
interface ExampleState { question: string; answer: string }

const knowledgeVec = async (k: { category: string; title: string; content: string }) => JSON.stringify(await embed(`${k.category} | ${k.title}\n${k.content}`));

export async function saveTeaching(raw: Partial<TeachProposal>, staffId: string, now = Date.now()): Promise<Saved> {
  const db = supabaseAdmin();
  const targetId = typeof raw.target?.id === "string" ? raw.target.id : null;
  const { data: cur } = targetId
    ? await db.from("knowledge_items").select("category, title, content, source, active, expires_at, review_status, updated_at").eq("id", targetId).maybeSingle()
    : { data: null };
  if (targetId && (!cur || cur.source !== "manual" || cur.category === SYMPTOM_GUIDE_CATEGORY)) return fail("แก้รายการนี้จากที่นี่ไม่ได้", 409);
  // เนื้อหาเดิมใช้จากฐานข้อมูล ไม่ใช้ที่หน้าเว็บส่งมา
  const target = targetId && cur ? { id: targetId, title: cur.title as string, content: cur.content as string, updated_at: String(raw.target?.updated_at) } : null;
  const checked = checkProposal({ ...raw, target }, now);
  if (!checked.ok) return fail(checked.error);
  const p = checked.proposal;
  const nowIso = new Date(now).toISOString();

  if (p.kind === "example") {
    const after: ExampleState = { question: p.title, answer: p.content };
    const { data, error } = await db.from("reply_examples")
      .insert({ ...after, starred: true, active: true, created_by: staffId, source: "teach", embedding: JSON.stringify(await embed(p.title)) }).select("id").single();
    if (error || !data) return fail(error?.message ?? "บันทึกไม่สำเร็จ", 500);
    return log("example", "reply_examples", data.id as string, null, after, false);
  }

  const after: KnowledgeState = {
    category: p.category, title: p.title, content: p.content, expires_at: p.expires_on ? expiryIso(p.expires_on) : null,
    review_status: p.medical ? "draft" : "approved", updated_at: nowIso,
  };
  if (!p.target || !cur) {
    const { data, error } = await db.from("knowledge_items")
      .insert({ ...after, active: true, updated_by: staffId, embedding: await knowledgeVec(after) }).select("id").single();
    if (error || !data) return fail(error?.message ?? "บันทึกไม่สำเร็จ", 500);
    return log(p.kind, "knowledge_items", data.id as string, null, after, p.medical);
  }

  if (!cur.active || Date.parse(cur.updated_at as string) !== Date.parse(p.target.updated_at)) return fail(CHANGED, 409);
  const next = { ...after, category: cur.category as string, expires_at: cur.expires_at as string | null };
  const { category, title, content, expires_at, review_status, updated_at } = cur as unknown as KnowledgeState;
  // ตรวจ updated_at ซ้ำในคำสั่งเดียวกัน กันสองคนบันทึกพร้อมกัน
  const { data: done, error } = await db.from("knowledge_items").update({ ...next, updated_by: staffId, embedding: await knowledgeVec(next) })
    .eq("id", p.target.id).eq("updated_at", cur.updated_at as string).select("id");
  if (error) return fail(error.message, 500);
  if (!done?.length) return fail(CHANGED, 409);
  return log(p.kind, "knowledge_items", p.target.id, { category, title, content, expires_at, review_status, updated_at }, next, false);

  async function log(kind: TeachKind, target_table: string, target_id: string, before: object | null, state: object, draft: boolean): Promise<Saved> {
    const { data, error: e } = await db.from("ai_teachings").insert({ kind, target_table, target_id, before, after: state, created_by: staffId, reverted_at: null }).select("id").single();
    if (e || !data) return fail("บันทึกความรู้แล้ว แต่บันทึกประวัติไม่สำเร็จ", 500);
    return { ok: true, id: data.id as string, draft };
  }
}

export interface TeachLog { id: string; kind: TeachKind; title: string; content: string; edited: boolean; expires_at: string | null; draft: boolean; by: string | null; created_at: string; reverted_at: string | null }
export const TEACH_PAGE = 10;

export async function listTeachings(page = 0): Promise<{ items: TeachLog[]; total: number }> {
  const db = supabaseAdmin();
  const { data, count, error } = await db.from("ai_teachings")
    .select("id, kind, before, after, created_by, created_at, reverted_at", { count: "exact" })
    .order("created_at", { ascending: false }).range(page * TEACH_PAGE, page * TEACH_PAGE + TEACH_PAGE - 1);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; kind: TeachKind; before: object | null; after: Partial<KnowledgeState & ExampleState>; created_by: string | null; created_at: string; reverted_at: string | null }[];
  const ids = [...new Set(rows.map((r) => r.created_by).filter(Boolean))] as string[];
  const { data: staff } = ids.length ? await db.from("staff").select("id, display_name").in("id", ids) : { data: [] };
  const names = new Map(((staff ?? []) as { id: string; display_name: string }[]).map((s) => [s.id, s.display_name]));
  return {
    total: count ?? rows.length,
    items: rows.map((r) => ({
      id: r.id, kind: r.kind, title: r.after.title ?? r.after.question ?? "", content: r.after.content ?? r.after.answer ?? "",
      edited: !!r.before, expires_at: r.after.expires_at ?? null, draft: r.after.review_status === "draft",
      by: r.created_by ? names.get(r.created_by) ?? null : null, created_at: r.created_at, reverted_at: r.reverted_at,
    })),
  };
}

/** เพิ่มใหม่ = ปิดใช้ · แก้ของเดิม = คืนค่าก่อนแก้ ถ้ายังไม่มีใครแก้ทับ */
export async function revertTeaching(id: string, staffId: string, now = Date.now()): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const db = supabaseAdmin();
  const { data: t } = await db.from("ai_teachings").select("target_table, target_id, before, after, reverted_at").eq("id", id).maybeSingle();
  if (!t) return fail("ไม่พบรายการ", 404);
  if (t.reverted_at) return fail("ย้อนกลับไปแล้ว", 409);
  const nowIso = new Date(now).toISOString();

  if (t.target_table === "reply_examples") {
    const { error } = await db.from("reply_examples").update({ active: false }).eq("id", t.target_id);
    if (error) return fail(error.message, 500);
  } else {
    const after = t.after as KnowledgeState;
    const before = t.before as KnowledgeState | null;
    const { data: cur } = await db.from("knowledge_items").select("updated_at").eq("id", t.target_id).maybeSingle();
    if (!cur) return fail("ไม่พบข้อมูลนี้แล้ว", 404);
    if (before && Date.parse(cur.updated_at as string) !== Date.parse(after.updated_at)) return fail(CHANGED, 409);
    const patch = before ? { ...before, updated_at: nowIso, updated_by: staffId, embedding: await knowledgeVec(before) } : { active: false };
    const { data: done, error } = await db.from("knowledge_items").update(patch).eq("id", t.target_id).eq("updated_at", cur.updated_at as string).select("id");
    if (error) return fail(error.message, 500);
    if (!done?.length) return fail(CHANGED, 409);
  }
  const { error } = await db.from("ai_teachings").update({ reverted_at: nowIso, reverted_by: staffId }).eq("id", id);
  return error ? fail(error.message, 500) : { ok: true };
}

/** cron: ปิดใช้ข้อมูลชั่วคราวที่หมดอายุ */
export async function expireKnowledge(now = Date.now()): Promise<number> {
  const { data, error } = await supabaseAdmin().from("knowledge_items").update({ active: false })
    .eq("active", true).lte("expires_at", new Date(now).toISOString()).select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}
