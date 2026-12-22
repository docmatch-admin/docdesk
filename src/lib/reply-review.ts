import { scrubPII } from "./pii";
import { generateSuggestions, pendingCustomerText } from "./suggest";
import { supabaseAdmin } from "./supabase/admin";
import type { SuggestionOption } from "./types";

/** เทียบคำตอบ AI เดิม / แบบใหม่ / ที่เจ้าหน้าที่ส่งจริง ด้วยคำถามจริง ไม่บันทึกและไม่ส่งอะไรถึงลูกค้า */
export const REVIEW_COUNT = 10;
const REVIEW_DAYS = 30;

export interface ReviewResult { question: string; before: string; after: string; staff: string | null; needsHuman: boolean; note: string | null }

interface Row { id: string; conversation_id: string; trigger_message_id: string | null; options: SuggestionOption[] | null; created_at: string }

/** คำแนะนำล่าสุดแชทละ 1 รายการ ไม่รวมแชทลับ */
export async function reviewCandidates(now = Date.now()): Promise<string[]> {
  const db = supabaseAdmin();
  const { data } = await db.from("suggestions").select("id, conversation_id, trigger_message_id, options, created_at")
    .gte("created_at", new Date(now - REVIEW_DAYS * 86_400_000).toISOString())
    .order("created_at", { ascending: false }).limit(100);
  const seen = new Set<string>();
  const rows = ((data ?? []) as Row[]).filter((r) => {
    if (!r.trigger_message_id || !r.options?.length || seen.has(r.conversation_id)) return false;
    seen.add(r.conversation_id);
    return true;
  });
  if (!rows.length) return [];
  const { data: convs } = await db.from("conversations").select("id, sensitive").in("id", rows.map((r) => r.conversation_id));
  const open = new Set(((convs ?? []) as { id: string; sensitive: boolean | null }[]).filter((c) => !c.sensitive).map((c) => c.id));
  return rows.filter((r) => open.has(r.conversation_id)).slice(0, REVIEW_COUNT).map((r) => r.id);
}

/** ลบชื่อลูกค้าออกจากข้อความที่แสดง */
export function maskNames(text: string, names: (string | null | undefined)[]): string {
  const parts = names.flatMap((n) => [n?.trim() ?? "", ...(n?.trim().split(/\s+/) ?? [])]).filter((p) => [...p].length >= 3);
  return [...new Set(parts)].sort((a, b) => b.length - a.length).reduce((t, p) => t.split(p).join("[ชื่อ]"), scrubPII(text));
}

export async function reviewOne(suggestionId: string): Promise<ReviewResult | null> {
  const db = supabaseAdmin();
  const { data: s } = await db.from("suggestions").select("id, conversation_id, trigger_message_id, options, created_at").eq("id", suggestionId).maybeSingle();
  const row = s as Row | null;
  if (!row?.trigger_message_id) return null;
  const [{ data: conv }, { data: trigger }] = await Promise.all([
    db.from("conversations").select("sensitive, contacts(display_name, platform_name)").eq("id", row.conversation_id).maybeSingle(),
    db.from("messages").select("created_at").eq("id", row.trigger_message_id).maybeSingle(),
  ]);
  if (!conv || conv.sensitive || !trigger) return null;
  const until = trigger.created_at as string;
  const contactRaw = (conv as { contacts?: unknown }).contacts;
  const contact = (Array.isArray(contactRaw) ? contactRaw[0] : contactRaw) as { display_name?: string | null; platform_name?: string | null } | null;

  const [{ data: past }, { data: replies }, next] = await Promise.all([
    db.from("messages").select("id, direction, sender_type, body, body_th, created_at").eq("conversation_id", row.conversation_id)
      .neq("imported", true).neq("sender_type", "system").lte("created_at", until).order("created_at", { ascending: false }).limit(15),
    db.from("messages").select("body, body_th").eq("conversation_id", row.conversation_id)
      .eq("direction", "out").eq("sender_type", "staff").gt("created_at", until).order("created_at", { ascending: true }).limit(1),
    generateSuggestions(row.conversation_id, { replayUntil: until }),
  ]);
  const mask = (t: string) => maskNames(t, [contact?.display_name, contact?.platform_name]);
  const { text } = pendingCustomerText(((past ?? []) as Parameters<typeof pendingCustomerText>[0]).slice().reverse());
  const reply = (replies ?? [])[0] as { body: string; body_th: string | null } | undefined;
  const best = next.options[0];
  return {
    question: mask(text),
    before: mask(row.options?.[0]?.text ?? ""),
    after: mask(best?.text ?? ""),
    staff: reply ? mask(reply.body_th || reply.body) || null : null,
    needsHuman: next.needs_human,
    note: best?.note ?? null,
  };
}
