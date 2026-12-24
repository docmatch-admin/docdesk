import { getSetting } from "./mode";
import { maskNames } from "./reply-review";
import { pendingCustomerText } from "./suggest";
import { supabaseAdmin } from "./supabase/admin";
import { classifyClosingMessage } from "./suggest-rules";
import { hasSymptomSignal } from "./symptom-rules";
import type { SuggestionOption } from "./types";

/** คำถามที่ AI ตอบได้แค่ "ให้เจ้าหน้าที่ตรวจสอบ" พร้อมคำตอบที่เจ้าหน้าที่ส่งจริง ให้แอดมินกดสอน */
export interface TeachGap { id: string; question: string; staff: string | null }
export const MAX_GAPS = 8;
const GAP_DAYS = 30;
const DISMISSED_KEY = "teach_gaps_dismissed";
const MAX_DISMISSED = 500;
const MAX_QUESTION = 200;

const NO_ANSWER = /(ตรวจสอบ|เช็ค|เช็ก|สอบถาม)[^\n]{0,60}(แจ้งกลับ|ให้นะคะ|ให้ค่ะ|ติดต่อกลับ)|เจ้าหน้าที่จะ(แจ้ง|ตรวจสอบ|ติดต่อ)/;
export const isNoAnswer = (text: string) => NO_ANSWER.test(text);
/** เรื่องเฉพาะคนสอนไม่ได้ */
const PERSONAL = /ผล(เลือด|ตรวจ|แล็บ|แลบ|แลป)(ของ|ผม|ฉัน|หนู|ออก)|นัดของ|คิวของ|เลื่อนนัด|ยกเลิก|แจ้งนะ/;

export async function listGaps(now = Date.now()): Promise<TeachGap[]> {
  const db = supabaseAdmin();
  const [{ data }, dismissedRaw] = await Promise.all([
    db.from("suggestions").select("id, conversation_id, trigger_message_id, options, created_at")
      .gte("created_at", new Date(now - GAP_DAYS * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(200),
    getSetting<string[]>(DISMISSED_KEY, []),
  ]);
  const dismissed = new Set(Array.isArray(dismissedRaw) ? dismissedRaw : []);
  const seen = new Set<string>();
  const rows = ((data ?? []) as { id: string; conversation_id: string; trigger_message_id: string | null; options: SuggestionOption[] | null }[])
    .filter((r) => r.trigger_message_id && r.options?.length && isNoAnswer(r.options[0].text) && !dismissed.has(r.id))
    .filter((r) => !seen.has(r.trigger_message_id!) && !!seen.add(r.trigger_message_id!))
    .slice(0, MAX_GAPS * 2);
  if (!rows.length) return [];
  const { data: convs } = await db.from("conversations").select("id, sensitive, contacts(display_name, platform_name)").in("id", [...new Set(rows.map((r) => r.conversation_id))]);
  const byId = new Map(((convs ?? []) as { id: string; sensitive: boolean | null; contacts?: unknown }[]).map((c) => [c.id, c]));

  const found = await Promise.all(rows.map(async (r): Promise<TeachGap | null> => {
    const conv = byId.get(r.conversation_id);
    if (!conv || conv.sensitive) return null;
    const { data: trigger } = await db.from("messages").select("created_at").eq("id", r.trigger_message_id!).maybeSingle();
    if (!trigger) return null;
    const at = trigger.created_at as string;
    const [{ data: past }, { data: next }] = await Promise.all([
      db.from("messages").select("id, direction, sender_type, body, body_th, created_at").eq("conversation_id", r.conversation_id)
        .neq("imported", true).neq("sender_type", "system").lte("created_at", at).order("created_at", { ascending: false }).limit(8),
      db.from("messages").select("body, body_th").eq("conversation_id", r.conversation_id)
        .eq("direction", "out").eq("sender_type", "staff").gt("created_at", at).order("created_at", { ascending: true }).limit(1),
    ]);
    const c = (Array.isArray(conv.contacts) ? conv.contacts[0] : conv.contacts) as { display_name?: string | null; platform_name?: string | null } | null;
    const mask = (t: string) => maskNames(t, [c?.display_name, c?.platform_name]).replace(/\s*\n\s*/g, " ").trim();
    const question = mask(pendingCustomerText(((past ?? []) as Parameters<typeof pendingCustomerText>[0]).slice().reverse()).text);
    if (!question || [...question].length > MAX_QUESTION || classifyClosingMessage(question) || PERSONAL.test(question) || hasSymptomSignal(question)) return null;
    const reply = ((next ?? []) as { body: string; body_th: string | null }[])[0];
    const staff = reply ? mask(reply.body_th || reply.body || "") : "";
    return { id: r.id, question, staff: staff && !isNoAnswer(staff) ? staff.slice(0, 400) : null };
  }));
  return found.filter((g): g is TeachGap => !!g).slice(0, MAX_GAPS);
}

export async function dismissGap(id: string) {
  const old = await getSetting<string[]>(DISMISSED_KEY, []);
  const value = [...new Set([...(Array.isArray(old) ? old : []), id])].slice(-MAX_DISMISSED);
  const { error } = await supabaseAdmin().from("settings").upsert({ key: DISMISSED_KEY, value }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}
