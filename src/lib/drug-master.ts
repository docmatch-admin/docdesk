import { normalizePlan } from "./health-book-staff-rules";
import { RCPT_KEY, RCPT_URL } from "./receipt-patients";
import { supabaseAdmin } from "./supabase/admin";

/**
 * ข้อมูลยากลางอยู่ที่ระบบยา (หน้า "ข้อมูลยา"): รูปยา · วิธีกินตั้งต้น · ข้อความฉลาก
 * DocDesk เก็บสำเนาไว้ในตารางเดิม (hb_drug_looks / hb_drug_presets / hb_drug_labels) พิมพ์ฉลากจึงไม่ต้องรอระบบยา
 * - ดึง: เฉพาะยาที่เปลี่ยนตั้งแต่ครั้งก่อน · ระบบยาชนะเสมอ
 * - ส่งกลับ: ยาที่ระบบยายังไม่มีข้อมูลเท่านั้น (ยาใหม่ที่ AI ร่างหรือเจ้าหน้าที่ตรวจตอนพิมพ์)
 * ไม่มี token / ระบบยายังไม่ได้ติดตั้ง / ล่ม = ใช้สำเนาเดิมต่อ
 */
const KEY = "drug_master_sync";
const LABEL = ["th_name", "form_th", "form_en", "ind_th", "ind_en", "warn_th", "warn_en"] as const;
type LabelText = Record<(typeof LABEL)[number], string>;
interface MasterLook { from_date: string; shape: string; color1: string; color2: string | null; scored: boolean; coated: boolean }
interface MasterDrug extends LabelText { icode: string; name: string; plan: unknown; repack: boolean; confirmed: boolean; looks: MasterLook[] }
interface SyncState { since: string; at: string; pushed: string }

const db = () => supabaseAdmin();
async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${RCPT_URL}/rest/v1/rpc/${fn}`, {
    method: "POST", headers: { apikey: RCPT_KEY, Authorization: `Bearer ${RCPT_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: process.env.RCPT_PATIENT_TOKEN, ...body }), signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`ระบบยาตอบ ${res.status}`);
  return (await res.json()) as T;
}
async function stateOf(): Promise<SyncState | null> {
  const { data } = await db().from("settings").select("value").eq("key", KEY).maybeSingle();
  const v = (data as { value?: Partial<SyncState> } | null)?.value;
  return v?.since && v.at ? { since: v.since, at: v.at, pushed: v.pushed ?? v.at } : null;
}
/** ระบบยาเป็นเจ้าของข้อมูลแล้ว (ดึงสำเร็จอย่างน้อย 1 ครั้ง) */
export const masterOn = async () => !!(await stateOf().catch(() => null));

/** ส่งข้อมูลที่เพิ่มใน DocDesk ให้ระบบยา (ฝั่งโน้นรับเฉพาะช่องที่ยังว่าง/ยังไม่ตรวจ) */
async function push(since: string | null) {
  let p = db().from("hb_drug_presets").select("icode, plan, updated_at");
  let l = db().from("hb_drug_labels").select(`icode, ${LABEL.join(", ")}, repack, confirmed, updated_at`);
  if (since) { p = p.gt("updated_at", since); l = l.gt("updated_at", since); }
  const [{ data: plans, error: e1 }, { data: labels, error: e2 }] = await Promise.all([p, l]);
  if (e1 || e2) throw new Error("อ่านข้อมูลยาใน DocDesk ไม่สำเร็จ");
  const rows = new Map<string, { icode: string; plan?: unknown; label?: unknown }>();
  const row = (icode: string) => rows.get(icode) ?? rows.set(icode, { icode }).get(icode)!;
  for (const r of (plans ?? []) as { icode: string; plan: unknown }[]) { const v = normalizePlan(r.plan); if (v && (v.prn || v.times.length)) row(r.icode).plan = v; }
  for (const r of (labels ?? []) as unknown as (LabelText & { icode: string; repack: boolean; confirmed: boolean })[]) {
    row(r.icode).label = { ...Object.fromEntries(LABEL.map((k) => [k, r[k] ?? ""])), repack: r.repack, confirmed: r.confirmed };
  }
  const all = [...rows.values()];
  for (let i = 0; i < all.length; i += 200) await rpc("docdesk_drug_master_put", { p_rows: all.slice(i, i + 200) });
}

async function pull(since: string | null, now: string) {
  const r = await rpc<{ now: string; drugs: MasterDrug[] }>("docdesk_drug_master", { p_since: since });
  const drugs = Array.isArray(r.drugs) ? r.drugs : [], ids = drugs.map((d) => d.icode);
  if (!ids.length) return { next: r.now, n: 0 };
  const [{ data: had }, { data: plans }] = await Promise.all([
    db().from("hb_drug_labels").select(`icode, ${LABEL.join(", ")}, repack, confirmed`).in("icode", ids),
    db().from("hb_drug_presets").select("icode, plan").in("icode", ids),
  ]);
  const cur = new Map(((had ?? []) as unknown as (LabelText & { icode: string; repack: boolean; confirmed: boolean })[]).map((x) => [x.icode, x]));
  const curPlan = new Map(((plans ?? []) as { icode: string; plan: unknown }[]).map((x) => [x.icode, JSON.stringify(normalizePlan(x.plan))]));
  // เขียนเฉพาะที่ต่าง ไม่งั้นรอบหน้าจะส่งกลับไปมาไม่จบ
  const presets = drugs.flatMap((d) => { const plan = normalizePlan(d.plan); return plan && JSON.stringify(plan) !== curPlan.get(d.icode) ? [{ icode: d.icode, name: d.name, plan, updated_by: null, updated_at: now }] : []; });
  const labels = drugs.flatMap((d) => {
    const c = cur.get(d.icode);
    if (!d.th_name.trim() || (c && LABEL.every((k) => c[k] === d[k]) && c.repack === d.repack && c.confirmed === d.confirmed)) return [];
    return [{ icode: d.icode, name: d.name, ...Object.fromEntries(LABEL.map((k) => [k, d[k]])), repack: d.repack, confirmed: d.confirmed, updated_by: null, updated_at: now }];
  });
  const looks = drugs.filter((d) => d.looks.length);
  const res = await Promise.all([
    presets.length ? db().from("hb_drug_presets").upsert(presets, { onConflict: "icode" }) : null,
    labels.length ? db().from("hb_drug_labels").upsert(labels, { onConflict: "icode" }) : null,
    looks.length ? db().from("hb_drug_looks").upsert(looks.flatMap((d) => d.looks.map((k) => ({ icode: d.icode, ...k, updated_at: now }))), { onConflict: "icode,from_date" }) : null,
  ]);
  if (res.some((x) => x?.error)) throw new Error("บันทึกข้อมูลยาไม่สำเร็จ");
  // รูปที่ถูกลบ/แก้วันที่ในระบบยา
  const { data: mine } = looks.length ? await db().from("hb_drug_looks").select("icode, from_date").in("icode", looks.map((d) => d.icode)) : { data: [] };
  const keep = new Set(looks.flatMap((d) => d.looks.map((k) => `${d.icode}|${k.from_date}`)));
  for (const x of (mine ?? []) as { icode: string; from_date: string }[]) if (!keep.has(`${x.icode}|${x.from_date}`)) await db().from("hb_drug_looks").delete().eq("icode", x.icode).eq("from_date", x.from_date);
  return { next: r.now, n: drugs.length };
}

/** ซิงก์ถ้าห่างจากครั้งก่อนเกิน minMs · คืนจำนวนยาที่ดึงมา หรือ null = ยังไม่ถึงเวลา/ไม่ได้ตั้งค่า */
export async function syncDrugMaster(minMs = 5 * 60_000, now = Date.now()): Promise<number | null> {
  if (!process.env.RCPT_PATIENT_TOKEN) return null;
  const st = await stateOf();
  if (st && now - Date.parse(st.at) < minMs) return null;
  const at = new Date(now).toISOString();
  await push(st?.pushed ?? null);
  const { next, n } = await pull(st?.since ?? null, at);
  await db().from("settings").upsert({ key: KEY, value: { since: next, at, pushed: at } satisfies SyncState }, { onConflict: "key" });
  return n;
}
