import { bangkokClock, bangkokToday, pickLanguage } from "./appointment-rules";
import { lineSendMessages } from "./channels/line";
import { LineQuotaError } from "./channels/line-log";
import { medDueOn, parseSubject, shortHn } from "./health-book-rules";
import { doseReply, dueItems, monthlyMessages, parseDoseData, reminderFlex, type RemindMed, type ReminderPerson } from "./med-reminder-rules";
import { hnVariants, normalizeHn } from "./patient-link-store";
import { lineQuotaState } from "./line-quota";
import { supabaseAdmin } from "./supabase/admin";
import { bookUrl } from "./telemed-book";

/** เตือนกินยาทาง LINE (cron ทุก 5 นาที) + ปุ่ม "ใช้ยาแล้ว" ในแชท */
const db = () => supabaseAdmin();
export const REMINDER_KEY = "health_book_reminders";
const COLS = "id, subject, name, dose, times, meal, start_date, end_date, active, prn, alt_day, method";

export async function remindersEnabled(): Promise<boolean> {
  const { data } = await db().from("settings").select("value").eq("key", REMINDER_KEY).maybeSingle();
  return ((data as { value?: { enabled?: unknown } } | null)?.value?.enabled) === true;
}

/** อ่านครบทุกแถว (PostgREST ให้ครั้งละไม่เกิน 1,000) · ids แบ่งชุดละ 200 ไม่ให้ URL ยาวเกิน */
async function readAll<T>(ids: string[] | null, q: (part: string[], from: number, to: number) => PromiseLike<{ data: unknown; error?: unknown }>): Promise<T[]> {
  const parts = ids ? Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => ids.slice(i * 200, i * 200 + 200)) : [[]];
  const out: T[] = [];
  for (const part of parts) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await q(part, from, from + 999);
      if (error) throw error;
      const rows = (data ?? []) as T[];
      out.push(...rows);
      if (rows.length < 1000) break;
    }
  }
  return out;
}

interface Account { uid: string; lang: "th" | "en"; people: Map<string, string> }

/** ยาที่เปิดเตือนของทุกคน + บัญชี LINE ที่ต้องได้ข้อความ */
async function remindTargets(day: string): Promise<{ meds: Map<string, RemindMed[]>; accounts: Account[] }> {
  const rows = (await readAll<RemindMed>(null, (_p, a, b) => db().from("hb_meds").select(COLS).eq("active", true).eq("remind", true).lte("start_date", day).order("id").range(a, b)))
    .filter((m) => !m.end_date || m.end_date >= day);
  const meds = new Map<string, RemindMed[]>();
  for (const m of rows) (meds.get(m.subject) ?? meds.set(m.subject, []).get(m.subject)!).push(m);
  const accounts = await accountsFor([...meds.keys()]);
  return { meds, accounts };
}

/**
 * บัญชี LINE ของแต่ละคน: คนที่มี HN = บัญชีของคนไข้เอง ไม่มีจึงส่งบัญชีญาติ · คนที่เพิ่มเอง = บัญชีที่เพิ่ม
 * ตัดบัญชีที่ปิดเตือนในสมุด และบัญชีที่บล็อกคลินิก
 */
async function accountsFor(subjects: string[]): Promise<Account[]> {
  const hns = new Map<string, string>(); // ทุกรูปแบบของ HN → subject
  const pids: string[] = [];
  for (const s of subjects) {
    const p = parseSubject(s);
    if (p?.kind === "hn") for (const v of hnVariants(p.hn)) hns.set(v, s);
    else if (p?.kind === "p") pids.push(p.id);
  }
  const [links, own, { data: chs }] = await Promise.all([
    readAll<{ conversation_id: string; hn: string; role: string | null; patient_name: string | null }>([...hns.keys()], (part, a, b) => db().from("patient_links").select("conversation_id, hn, role, patient_name").in("hn", part).order("conversation_id").range(a, b)),
    readAll<{ id: string; line_user_id: string; name: string }>(pids, (part, a, b) => db().from("hb_people").select("id, line_user_id, name").in("id", part).order("id").range(a, b)),
    db().from("channels").select("id").eq("type", "line"),
  ]);
  const lineCh = new Set(((chs ?? []) as { id: string }[]).map((c) => c.id));
  const convs = await readAll<{ id: string; contact_id: string }>([...new Set(links.map((l) => l.conversation_id))], (part, a, b) => db().from("conversations").select("id, contact_id").in("id", part).order("id").range(a, b));
  type C = { id: string; channel_id: string; external_id: string; language: string | null; line_unfollowed_at?: string | null };
  const CC = "id, channel_id, external_id, language, line_unfollowed_at";
  const [byId, byUid] = await Promise.all([
    readAll<C>([...new Set(convs.map((c) => c.contact_id))], (part, a, b) => db().from("contacts").select(CC).in("id", part).order("id").range(a, b)),
    readAll<C>([...new Set(own.map((p) => p.line_user_id))], (part, a, b) => db().from("contacts").select(CC).in("external_id", part).order("id").range(a, b)),
  ]);
  const contact = new Map(byId.filter((c) => lineCh.has(c.channel_id)).map((c) => [c.id, c]));
  const byUser = new Map([...byUid, ...byId].filter((c) => lineCh.has(c.channel_id)).map((c) => [c.external_id, c]));
  const convUser = new Map(convs.flatMap((c) => { const k = contact.get(c.contact_id); return k ? [[c.id, k.external_id] as const] : []; }));

  const pairs: { uid: string; subject: string; name: string }[] = [];
  const bySubject = new Map<string, { uid: string; role: string; name: string }[]>();
  for (const l of links) {
    const uid = convUser.get(l.conversation_id), subject = hns.get(l.hn);
    if (!uid || !subject) continue;
    const name = l.patient_name?.trim() || `HN ${shortHn(normalizeHn(l.hn) ?? l.hn)}`;
    (bySubject.get(subject) ?? bySubject.set(subject, []).get(subject)!).push({ uid, role: l.role === "relative" ? "relative" : "patient", name });
  }
  for (const [subject, list] of bySubject) {
    const mine = list.filter((x) => x.role === "patient");
    for (const x of mine.length ? mine : list) pairs.push({ uid: x.uid, subject, name: x.name });
  }
  for (const p of own) pairs.push({ uid: p.line_user_id, subject: `p:${p.id}`, name: p.name });

  const uids = [...new Set(pairs.map((p) => p.uid))].filter((u) => !byUser.get(u)?.line_unfollowed_at);
  const off = new Set((await readAll<{ line_user_id: string; reminders: boolean }>(uids, (part, a, b) => db().from("hb_prefs").select("line_user_id, reminders").in("line_user_id", part).order("line_user_id").range(a, b)))
    .filter((p) => p.reminders === false).map((p) => p.line_user_id));
  const out = new Map<string, Account>();
  const ok = new Set(uids.filter((u) => !off.has(u)));
  for (const p of pairs) {
    if (!ok.has(p.uid)) continue;
    const a = out.get(p.uid) ?? { uid: p.uid, lang: pickLanguage(byUser.get(p.uid)?.language ?? null), people: new Map<string, string>() };
    a.people.set(p.subject, p.name);
    out.set(p.uid, a);
  }
  return [...out.values()];
}

export interface ReminderRun { enabled: boolean; sent: number; failed: number; quotaLow?: boolean }

export async function runMedReminders(now = Date.now()): Promise<ReminderRun> {
  const out: ReminderRun = { enabled: await remindersEnabled(), sent: 0, failed: 0 };
  if (!out.enabled) return out;
  const day = bangkokToday(now), clock = bangkokClock(now);
  const { meds, accounts } = await remindTargets(day);
  // ตัดเหลือคนที่มีมื้อถึงเวลาก่อน แล้วค่อยอ่านว่ากดไปหรือยัง (รอบส่วนใหญ่ไม่มีอะไรต้องอ่านต่อ)
  const waiting = new Map([...meds].filter(([, ms]) => dueItems(ms, new Set(), day, clock).length));
  const medIds = [...waiting.values()].flat().map((m) => m.id);
  if (!medIds.length) return out;
  const logs = await readAll<{ med_id: string; slot: string }>(medIds, (part, a, b) => db().from("hb_med_logs").select("med_id, slot").in("med_id", part).eq("day", day).order("id").range(a, b));
  const taken = new Set(logs.map((l) => `${l.med_id}|${l.slot}`));
  const jobs = accounts.flatMap((a) => {
    const people: ReminderPerson[] = [...a.people].flatMap(([subject, name]) => { const items = dueItems(waiting.get(subject) ?? [], taken, day, clock); return items.length ? [{ name, items }] : []; });
    return people.length ? [{ a, people }] : [];
  });
  if (!jobs.length) return out;
  // โควตา LINE เหลือน้อย: เก็บไว้ให้นัดหมายและผลแล็บ
  const quota = await lineQuotaState(now).catch(() => null);
  if (quota && (quota.level === "low" || quota.level === "out")) return { ...out, quotaLow: true };
  let stop = false;
  const send = async ({ a, people }: (typeof jobs)[number]) => {
    if (stop) return;
    const slots = [...new Set(people.flatMap((p) => p.items.map((i) => i.slot)))];
    // จองก่อนส่ง: ได้แถวคืนเฉพาะมื้อที่ยังไม่เคยส่ง
    const { data: claimed, error } = await db().from("hb_med_reminders")
      .upsert(slots.map((slot) => ({ line_user_id: a.uid, day, slot, status: "sending" })), { onConflict: "line_user_id,day,slot", ignoreDuplicates: true }).select("slot");
    if (error) throw error;
    const fresh = new Set(((claimed ?? []) as { slot: string }[]).map((r) => r.slot));
    const left = people.map((p) => ({ ...p, items: p.items.filter((i) => fresh.has(i.slot)) })).filter((p) => p.items.length);
    if (!left.length) return;
    const mark = (patch: Record<string, unknown>) => db().from("hb_med_reminders").update(patch).eq("line_user_id", a.uid).eq("day", day).in("slot", [...fresh]);
    try {
      await lineSendMessages(a.uid, [reminderFlex({ lang: a.lang, day, people: left, showNames: a.people.size > 1, bookUrl: bookUrl() })], undefined, { kind: "med", conversationId: null });
      await mark({ status: "sent" });
      out.sent++;
    } catch (e) {
      if (e instanceof LineQuotaError) { stop = true; out.quotaLow = true; }
      await mark({ status: "failed", error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
      out.failed++;
    }
  };
  for (let i = 0; i < jobs.length && !stop; i += 10) await Promise.all(jobs.slice(i, i + 10).map(send));
  return out;
}

/** หน้าตั้งค่า: บัญชีที่จะได้ข้อความ + ประมาณข้อความต่อเดือน + ผลของวันนี้ */
export async function reminderStats(now = Date.now()) {
  const day = bangkokToday(now);
  const [{ meds, accounts }, { data: today }] = await Promise.all([remindTargets(day), db().from("hb_med_reminders").select("status").eq("day", day).limit(1000)]);
  const rows = (today ?? []) as { status: string }[];
  return {
    accounts: accounts.length,
    monthly: accounts.reduce((n, a) => n + monthlyMessages([...a.people.keys()].flatMap((s) => meds.get(s) ?? []), day), 0),
    sentToday: rows.filter((r) => r.status === "sent").length, failedToday: rows.filter((r) => r.status === "failed").length,
  };
}

/** ปุ่ม "ใช้ยาแล้ว" ในการ์ดเตือน: บันทึกยาที่เปิดเตือนของมื้อนั้นให้ทุกคนที่บัญชีนี้ได้รับเตือน · กดซ้ำไม่บันทึกซ้ำ */
export async function takeFromReminder(uid: string, data: string, replyToken?: string, now = Date.now()): Promise<"saved" | "already" | "old" | "none"> {
  const d = parseDoseData(data);
  const today = bangkokToday(now);
  const { data: cs } = await db().from("contacts").select("language").eq("external_id", uid).limit(1);
  const lang = pickLanguage(((cs ?? []) as { language: string | null }[])[0]?.language ?? null);
  let res: Parameters<typeof doseReply>[1] = { kind: "none" };
  if (d && d.day !== today) res = { kind: "old", day: d.day };
  else if (d) {
    // ต้องเคยส่งเตือนมื้อนี้ให้บัญชีนี้จริง
    const { data: sent } = await db().from("hb_med_reminders").select("slot").eq("line_user_id", uid).eq("day", d.day).in("slot", d.slots);
    const slots = new Set(((sent ?? []) as { slot: string }[]).map((r) => r.slot));
    const subjects = slots.size ? await subjectsOf(uid) : [];
    const { data: ms } = subjects.length ? await db().from("hb_meds").select(COLS).in("subject", subjects).eq("active", true).eq("remind", true) : { data: [] };
    const items = ((ms ?? []) as RemindMed[]).filter((m) => medDueOn(m, d.day)).flatMap((m) => m.times.filter((t) => slots.has(t)).map((slot) => ({ id: m.id, name: m.name, slot })));
    if (items.length) {
      const { data: done } = await db().from("hb_med_logs")
        .upsert(items.map((i) => ({ med_id: i.id, day: d.day, slot: i.slot, via: "line", taken_at: new Date(now).toISOString() })), { onConflict: "med_id,day,slot", ignoreDuplicates: true }).select("med_id");
      const ids = new Set(((done ?? []) as { med_id: string }[]).map((r) => r.med_id));
      const names = [...new Set(items.filter((i) => ids.has(i.id)).map((i) => i.name.toUpperCase()))];
      res = names.length ? { kind: "saved", names } : { kind: "already" };
    }
  }
  // ตอบด้วย reply เท่านั้น (ฟรี) · token หมดอายุก็ไม่ push
  await lineSendMessages(uid, [{ type: "text", text: doseReply(lang, res) }], replyToken, { kind: "med", conversationId: null, replyOnly: true, tokenAgeMs: 0 }).catch((e) => console.error("dose reply failed", e instanceof Error ? e.message : e));
  return res.kind;
}

/** คนที่บัญชีนี้ได้รับเตือนแทน (กติกาเดียวกับตอนส่ง) */
async function subjectsOf(uid: string): Promise<string[]> {
  const [{ data: cs }, { data: own }] = await Promise.all([
    db().from("contacts").select("id").eq("external_id", uid), db().from("hb_people").select("id").eq("line_user_id", uid),
  ]);
  const ids = ((cs ?? []) as { id: string }[]).map((c) => c.id);
  const { data: convs } = ids.length ? await db().from("conversations").select("id").in("contact_id", ids) : { data: [] };
  const conv = ((convs ?? []) as { id: string }[]).map((c) => c.id);
  const { data: links } = conv.length ? await db().from("patient_links").select("hn").in("conversation_id", conv) : { data: [] };
  const mine = [...((links ?? []) as { hn: string }[]).flatMap((l) => { const hn = normalizeHn(l.hn); return hn ? [`hn:${hn}`] : []; }), ...((own ?? []) as { id: string }[]).map((p) => `p:${p.id}`)];
  const acc = (await accountsFor([...new Set(mine)])).find((a) => a.uid === uid);
  return acc ? [...acc.people.keys()] : [];
}
