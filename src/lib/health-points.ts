// แต้มสุขภาพ: เก็บ/คิด/แลก · คนไข้ที่มี HN เท่านั้น (subject = hn:XXXXXXXXX)
// คิดแต้มจากข้อมูลต้นทางทุกครั้ง แล้วเทียบกับบัญชี (เพิ่มที่ขาด ลบที่ต้นทางหายไป) · กติกาอยู่ใน health-points-rules
import { isTelemedVn } from "./telemed-rules";
import { supabaseAdmin } from "./supabase/admin";
import { bangkokToday } from "./appointment-rules";
import { hnVariants } from "./patient-link-store";
import { clinicVaccineRows, mergeVaccines, numberDoses, vaccineGroupOf } from "./vaccine-series";
import { parseSubject } from "./health-book-rules";
import {
  AUTO_RULES, DM_DRUG, HTN_DRUG, RULE_GROUPS, RULE_TEXT, applyCap, codeExpiry, computeAwards, makeCode, nextReward, normalizeCode, normalizePoints,
  pointsConfigError, yearEnd, type Award, type PointsConfig, type PointsInput, type RuleId,
} from "./health-points-rules";

const db = () => supabaseAdmin();
const KEY = "health_book_points";

export class PointsError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

const bkkDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const hnOf = (subject: string) => { const p = parseSubject(subject); return p?.kind === "hn" ? p.hn : null; };

export async function pointsConfig(): Promise<PointsConfig> {
  const { data } = await db().from("settings").select("value").eq("key", KEY).maybeSingle();
  return normalizePoints((data as { value?: unknown } | null)?.value);
}

export async function savePointsConfig(staffId: string, v: unknown): Promise<PointsConfig> {
  const err = pointsConfigError(v);
  if (err) throw new PointsError(err);
  const cfg = normalizePoints(v);
  void staffId;
  const { error } = await db().from("settings").upsert({ key: KEY, value: cfg }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  return cfg;
}

// ---------------------------------------------------------------------------
// ข้อมูลต้นทาง
// ---------------------------------------------------------------------------
async function flagsOf(subject: string) {
  const { data } = await db().from("hb_point_flags").select("dm, htn").eq("subject", subject).maybeSingle();
  const f = data as { dm: boolean; htn: boolean } | null;
  return { dm: !!f?.dm, htn: !!f?.htn };
}

async function inputsOf(subject: string, hn: string, today: string, cfg: PointsConfig): Promise<PointsInput> {
  const vars = hnVariants(hn);
  const y0 = `${today.slice(0, 4)}-01-01`;
  const from = cfg.startOn > y0 ? cfg.startOn : y0;
  const labFrom = addDays(from, -400);
  const [flags, visits, labHeads, appts, self, book, series] = await Promise.all([
    flagsOf(subject),
    db().from("his_visit_cache").select("vn, visit_date, bps, bpd").in("hn", vars).gte("visit_date", from).lte("visit_date", today).limit(400),
    db().from("lab_results").select("id, order_datetime").in("patient_id", vars).eq("values_status", "done").gte("order_datetime", `${labFrom}T00:00:00+07:00`).limit(200),
    db().from("appointments").select("id, appoint_date, status, purpose_text, series_label").in("hn", vars).gte("appoint_date", from).lte("appoint_date", yearEnd(today)).limit(400),
    db().from("hb_vitals").select("kind, measured_at, created_at").eq("subject", subject).eq("source", "self").gte("measured_at", `${from}T00:00:00+07:00`).limit(3000),
    db().from("hb_vaccines").select("id, name, dose_no, dose_total, given_on, source").eq("subject", subject).eq("source", "clinic").limit(300),
    clinicVaccineRows(hn).catch(() => []),
  ]);
  const heads = ((labHeads.data ?? []) as { id: string; order_datetime: string | null }[]).filter((h) => h.order_datetime);
  const dateOf = new Map(heads.map((h) => [h.id, bkkDay(h.order_datetime!)]));
  const values = heads.length
    ? ((await db().from("lab_result_values").select("result_id, name, value_num").in("result_id", heads.map((h) => h.id)).limit(4000)).data ?? []) as { result_id: string; name: string; value_num: number | null }[]
    : [];
  const bookVax = ((book.data ?? []) as { id: string; name: string; dose_no: number; dose_total: number | null; given_on: string }[])
    .map((v) => ({ id: v.id, name: vaccineGroupOf(v.name, v.name), doseNo: v.dose_no, doseTotal: v.dose_total, givenOn: v.given_on, nextDue: null as string | null, source: "clinic" }));
  const vax = numberDoses(mergeVaccines(bookVax, series) as { name: string; givenOn: string; doseNo: number; doseTotal: number | null }[])
    .filter((v) => !/คุมกำเนิด/.test(v.name));
  return {
    today,
    flags,
    visits: ((visits.data ?? []) as { vn: string; visit_date: string; bps: number | null; bpd: number | null }[])
      // ปรึกษาออนไลน์ไม่ใช่การมาที่คลินิก ไม่ได้แต้มมาตรวจ
      .filter((v) => !isTelemedVn(v.vn)).map((v) => ({ vn: v.vn, date: v.visit_date, sys: v.bps, dia: v.bpd })),
    labs: values.map((v) => ({ id: v.result_id, date: dateOf.get(v.result_id)!, name: v.name, value: v.value_num == null ? null : Number(v.value_num) })),
    appts: ((appts.data ?? []) as { id: string; appoint_date: string; status: string; purpose_text: string | null; series_label: string | null }[])
      .map((a) => ({ id: a.id, date: a.appoint_date, status: a.status, purpose: a.purpose_text ?? a.series_label ?? "" })),
    vaccines: vax.map((v) => ({ name: v.name, date: v.givenOn, doseNo: v.doseNo, doseTotal: v.doseTotal, yearly: v.name === "ไข้หวัดใหญ่" })),
    selfVitals: ((self.data ?? []) as { kind: "bp" | "sugar"; measured_at: string; created_at: string }[])
      .map((s) => ({ kind: s.kind, measuredOn: bkkDay(s.measured_at), createdOn: bkkDay(s.created_at) })),
  };
}

// ---------------------------------------------------------------------------
// คิดแต้ม → บัญชี
// ---------------------------------------------------------------------------
interface Row { id: string; rule: string; ref: string; pts: number; earned_on: string; note: string | null; staff_id?: string | null; created_at?: string }

/** รหัสที่เลยวันหมดอายุ → expired + คืนแต้ม */
async function expireCodes(subject: string | null, today: string) {
  let q = db().from("hb_point_codes").select("code, subject").eq("status", "open").lt("expires_on", today);
  if (subject) q = q.eq("subject", subject);
  const { data } = await q.limit(500);
  for (const c of (data ?? []) as { code: string; subject: string }[]) {
    const { data: upd } = await db().from("hb_point_codes").update({ status: "expired" }).eq("code", c.code).eq("status", "open").select("code");
    if ((upd ?? []).length) await db().from("hb_points").delete().eq("subject", c.subject).eq("ref", `redeem:${c.code}`);
  }
}

/** คิดแต้มของปีนี้ใหม่จากต้นทาง แล้วปรับบัญชีให้ตรง (เพิ่ม/แก้/ลบเฉพาะแต้มที่ระบบคิดเอง) */
export async function syncPoints(subject: string, now = Date.now()): Promise<void> {
  const hn = hnOf(subject);
  if (!hn) return;
  const today = bangkokToday(now);
  const cfg = await pointsConfig();
  await expireCodes(subject, today);
  if (today < cfg.startOn) return;
  const year = Number(today.slice(0, 4));
  const [input, existing] = await Promise.all([
    inputsOf(subject, hn, today, cfg),
    db().from("hb_points").select("id, rule, ref, pts, earned_on, note").eq("subject", subject).eq("year", year).limit(2000),
  ]);
  const rows = (existing.data ?? []) as Row[];
  const manual = rows.filter((r) => r.rule === "eye" || r.rule === "foot").map((r) => ({ earnedOn: r.earned_on, pts: r.pts }));
  const want = applyCap(cfg, computeAwards(cfg, input), manual);
  const auto = new Set<string>(AUTO_RULES);
  const have = new Map(rows.filter((r) => auto.has(r.rule)).map((r) => [r.ref, r]));
  const wantRefs = new Set(want.map((a) => a.ref));
  const gone = [...have.values()].filter((r) => !wantRefs.has(r.ref));
  const add: Award[] = [], change: [Row, Award][] = [];
  for (const a of want) {
    const h = have.get(a.ref);
    if (!h) add.push(a);
    else if (h.pts !== a.pts || h.earned_on !== a.earnedOn || (h.note ?? null) !== a.note) change.push([h, a]);
  }
  if (gone.length) await db().from("hb_points").delete().in("id", gone.map((r) => r.id));
  for (const [h, a] of change) await db().from("hb_points").update({ pts: a.pts, earned_on: a.earnedOn, note: a.note }).eq("id", h.id);
  if (add.length) {
    const { error } = await db().from("hb_points").upsert(
      add.map((a) => ({ subject, rule: a.rule, ref: a.ref, pts: a.pts, earned_on: a.earnedOn, year, note: a.note })),
      { onConflict: "subject,ref", ignoreDuplicates: true },
    );
    if (error) console.error("points insert failed", error.code);
  }
}

// ---------------------------------------------------------------------------
// อ่าน
// ---------------------------------------------------------------------------
/** ยอดเร็ว (หน้าแรก): ผลรวมแต้มปีนี้ ไม่คิดใหม่ */
export async function pointsBalance(subject: string, now = Date.now()): Promise<{ balance: number; expires: string; soon: boolean } | null> {
  if (!hnOf(subject)) return null;
  const today = bangkokToday(now);
  const [cfg, { data }] = await Promise.all([pointsConfig(), db().from("hb_points").select("pts").eq("subject", subject).eq("year", Number(today.slice(0, 4))).limit(3000)]);
  if (today < cfg.startOn) return null;
  const balance = ((data ?? []) as { pts: number }[]).reduce((n, r) => n + r.pts, 0);
  return { balance: Math.max(0, balance), expires: yearEnd(today), soon: today.slice(5, 7) === "12" };
}

const LOG_TEXT: Record<string, string> = { adjust: "เจ้าหน้าที่ปรับแต้ม", redeem: "แลกส่วนลด" };
function logLine(r: Row) {
  const what = RULE_TEXT[r.rule as RuleId]?.[0] ?? LOG_TEXT[r.rule] ?? r.rule;
  return { date: r.earned_on, pts: r.pts, what: r.rule === "redeem" ? `${what}${r.note ?? ""}` : what, note: r.rule === "redeem" ? null : r.note };
}

export interface PointsView {
  eligible: boolean; balance: number; expires: string; soon: boolean; startOn: string; started: boolean;
  next: { name: string; off: number; cost: number } | null;
  log: { date: string; pts: number; what: string; note: string | null }[];
  rewards: { id: string; name: string; off: number; cost: number }[];
  how: { group: string; items: { what: string; when: string; pts: number }[] }[];
  codes: { code: string; name: string; off: number; cost: number; expires: string }[];
}

export async function pointsView(subject: string, now = Date.now()): Promise<PointsView> {
  const today = bangkokToday(now);
  const cfg = await pointsConfig();
  const how = RULE_GROUPS.map(([group, ids]) => ({ group, items: ids.filter((id) => cfg.pts[id] > 0).map((id) => ({ what: RULE_TEXT[id][0], when: RULE_TEXT[id][1], pts: cfg.pts[id] })) })).filter((g) => g.items.length);
  const rewards = cfg.rewards.filter((r) => r.active).sort((a, b) => a.cost - b.cost).map(({ id, name, off, cost }) => ({ id, name, off, cost }));
  const base = { expires: yearEnd(today), soon: today.slice(5, 7) === "12", startOn: cfg.startOn, started: today >= cfg.startOn, rewards, how };
  if (!hnOf(subject)) return { ...base, eligible: false, balance: 0, next: null, log: [], codes: [] };
  await syncPoints(subject, now).catch((e) => console.error("points sync failed", e instanceof Error ? e.message : e));
  const year = Number(today.slice(0, 4));
  const [{ data: rows }, { data: codes }] = await Promise.all([
    db().from("hb_points").select("id, rule, ref, pts, earned_on, note, created_at").eq("subject", subject).eq("year", year).order("earned_on", { ascending: false }).order("created_at", { ascending: false }).limit(300),
    db().from("hb_point_codes").select("code, reward_name, off, cost, expires_on").eq("subject", subject).eq("status", "open").order("created_at", { ascending: false }).limit(20),
  ]);
  const list = (rows ?? []) as Row[];
  const balance = Math.max(0, list.reduce((n, r) => n + r.pts, 0));
  const nx = nextReward(cfg.rewards, balance);
  return {
    ...base, eligible: true, balance,
    next: nx ? { name: nx.name, off: nx.off, cost: nx.cost } : null,
    log: list.map(logLine),
    codes: ((codes ?? []) as { code: string; reward_name: string; off: number; cost: number; expires_on: string }[]).map((c) => ({ code: c.code, name: c.reward_name, off: c.off, cost: c.cost, expires: c.expires_on })),
  };
}

// ---------------------------------------------------------------------------
// แลกแต้ม (คนไข้) · ใช้รหัส (ระบบใบเสร็จ)
// ---------------------------------------------------------------------------
export async function redeemPoints(subject: string, rewardId: unknown, now = Date.now()) {
  if (!hnOf(subject)) throw new PointsError("แลกแต้มได้เฉพาะคนไข้ที่มี HN", 403);
  const today = bangkokToday(now);
  const cfg = await pointsConfig();
  if (today < cfg.startOn) throw new PointsError("ยังไม่เปิดให้แลกแต้ม");
  const r = cfg.rewards.find((x) => x.id === rewardId && x.active);
  if (!r) throw new PointsError("ไม่พบรางวัลนี้", 404);
  const view = await pointsView(subject, now);
  if (view.balance < r.cost) throw new PointsError("แต้มไม่พอ");
  const expires = codeExpiry(today);
  for (let i = 0; i < 5; i++) {
    const code = makeCode();
    const { error } = await db().from("hb_point_codes").insert({ code, subject, reward_id: r.id, reward_name: r.name, off: r.off, cost: r.cost, expires_on: expires, status: "open" });
    if (error) { if (error.code === "23505") continue; throw new Error(error.message); }
    const { error: e2 } = await db().from("hb_points").insert({ subject, rule: "redeem", ref: `redeem:${code}`, pts: -r.cost, earned_on: today, year: Number(today.slice(0, 4)), note: r.name });
    if (e2) { await db().from("hb_point_codes").delete().eq("code", code); throw new Error(e2.message); }
    // กันกดซ้ำพร้อมกันจนติดลบ: ถ้ายอดติดลบ ยกเลิกรหัสนี้
    const after = await pointsBalanceRaw(subject, Number(today.slice(0, 4)));
    if (after < 0) { await cancelCode(code); throw new PointsError("แต้มไม่พอ"); }
    return { code, name: r.name, off: r.off, cost: r.cost, expires };
  }
  throw new Error("สร้างรหัสไม่สำเร็จ");
}

async function pointsBalanceRaw(subject: string, year: number) {
  const { data } = await db().from("hb_points").select("pts").eq("subject", subject).eq("year", year).limit(3000);
  return ((data ?? []) as { pts: number }[]).reduce((n, r) => n + r.pts, 0);
}

/** ยกเลิกรหัสที่ยังไม่ใช้ → คืนแต้ม */
export async function cancelCode(code: unknown) {
  const c = normalizeCode(code);
  const { data } = await db().from("hb_point_codes").update({ status: "cancelled" }).eq("code", c).eq("status", "open").select("code, subject");
  const row = ((data ?? []) as { code: string; subject: string }[])[0];
  if (!row) throw new PointsError("ไม่พบรหัสที่ยังใช้ได้", 404);
  await db().from("hb_points").delete().eq("subject", row.subject).eq("ref", `redeem:${row.code}`);
  return { ok: true };
}

/** ระบบใบเสร็จตรวจรหัส (ยังไม่ใช้) */
export async function checkCode(code: unknown, now = Date.now()) {
  const c = normalizeCode(code);
  await expireCodes(null, bangkokToday(now));
  const { data } = await db().from("hb_point_codes").select("code, subject, reward_name, off, status, expires_on, used_at, used_ref").eq("code", c).maybeSingle();
  const r = data as { code: string; subject: string; reward_name: string; off: number; status: string; expires_on: string; used_at: string | null; used_ref: string | null } | null;
  if (!r) throw new PointsError("ไม่พบรหัสนี้", 404);
  return { code: r.code, hn: hnOf(r.subject), reward: r.reward_name, off: r.off, status: r.status, expires: r.expires_on, usedAt: r.used_at, usedRef: r.used_ref };
}

/** ระบบใบเสร็จใช้รหัส: ใช้ได้ครั้งเดียว (ใบเสร็จเดิมเรียกซ้ำได้ ไม่ผิด) */
export async function useCode(code: unknown, ref: unknown, now = Date.now()) {
  const c = normalizeCode(code);
  const usedRef = typeof ref === "string" ? ref.trim().slice(0, 60) : "";
  if (!usedRef) throw new PointsError("ต้องระบุเลขใบเสร็จ");
  const cur = await checkCode(c, now);
  if (cur.status === "used") {
    if (cur.usedRef === usedRef) return cur;
    throw new PointsError(`รหัสนี้ใช้ไปแล้วกับใบเสร็จ ${cur.usedRef ?? ""}`.trim(), 409);
  }
  if (cur.status !== "open") throw new PointsError(cur.status === "expired" ? "รหัสหมดอายุแล้ว" : "รหัสนี้ถูกยกเลิกแล้ว", 409);
  const { data } = await db().from("hb_point_codes").update({ status: "used", used_at: new Date(now).toISOString(), used_ref: usedRef }).eq("code", c).eq("status", "open").select("code");
  if (!(data ?? []).length) throw new PointsError("รหัสนี้ใช้ไม่ได้แล้ว", 409);
  return { ...cur, status: "used", usedRef };
}

/** ยกเลิกใบเสร็จที่ใช้รหัส → รหัสกลับมาใช้ได้ (ถ้ายังไม่หมดอายุ) */
export async function releaseCode(code: unknown, ref: unknown, now = Date.now()) {
  const c = normalizeCode(code);
  const cur = await checkCode(c, now);
  if (cur.status !== "used" || cur.usedRef !== ref) throw new PointsError("รหัสนี้ไม่ได้ใช้กับใบเสร็จนี้", 409);
  const today = bangkokToday(now);
  const status = cur.expires < today ? "expired" : "open";
  await db().from("hb_point_codes").update({ status, used_at: null, used_ref: null }).eq("code", c);
  if (status === "expired") await db().from("hb_points").delete().eq("subject", `hn:${cur.hn}`).eq("ref", `redeem:${c}`);
  return { ...cur, status, usedAt: null, usedRef: null };
}

// ---------------------------------------------------------------------------
// เจ้าหน้าที่
// ---------------------------------------------------------------------------
export interface StaffPoints {
  balance: number; started: boolean; startOn: string;
  flags: { dm: boolean; htn: boolean }; suggest: { dm: boolean; htn: boolean };
  checks: { eye: string | null; foot: string | null };
  log: { date: string; pts: number; what: string; note: string | null }[];
  codes: { code: string; name: string; off: number; expires: string }[];
}

export async function staffPoints(subject: string, now = Date.now()): Promise<StaffPoints | null> {
  const hn = hnOf(subject);
  if (!hn) return null;
  const today = bangkokToday(now);
  const v = await pointsView(subject, now);
  const year = Number(today.slice(0, 4));
  const [flags, checks, drugs] = await Promise.all([
    flagsOf(subject),
    db().from("hb_points").select("rule, earned_on").eq("subject", subject).eq("year", year).in("rule", ["eye", "foot"]),
    db().from("his_visit_drug_cache").select("drug_name").in("vn", (((await db().from("his_visit_cache").select("vn").in("hn", hnVariants(hn)).gte("visit_date", addDays(today, -365)).limit(100)).data ?? []) as { vn: string }[]).map((x) => x.vn).concat(["-"])).limit(500),
  ]);
  const names = ((drugs.data ?? []) as { drug_name: string }[]).map((d) => d.drug_name);
  const ck = (checks.data ?? []) as { rule: string; earned_on: string }[];
  return {
    balance: v.balance, started: v.started, startOn: v.startOn, flags,
    suggest: { dm: !flags.dm && names.some((n) => DM_DRUG.test(n)), htn: !flags.htn && names.some((n) => HTN_DRUG.test(n)) },
    checks: { eye: ck.find((c) => c.rule === "eye")?.earned_on ?? null, foot: ck.find((c) => c.rule === "foot")?.earned_on ?? null },
    log: v.log.slice(0, 12),
    codes: v.codes.map(({ code, name, off, expires }) => ({ code, name, off, expires })),
  };
}

export async function setPointFlags(subject: string, staffId: string, b: Record<string, unknown>) {
  if (!hnOf(subject)) throw new PointsError("ไม่มี HN", 400);
  const { error } = await db().from("hb_point_flags").upsert({ subject, dm: b.dm === true, htn: b.htn === true, updated_by: staffId, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  await syncPoints(subject).catch(() => undefined);
}

/** ตรวจตา/ตรวจเท้า: ติ๊ก = ได้แต้มของปีนี้ · เอาติ๊กออก = ลบ */
export async function setPointCheck(subject: string, staffId: string, kind: unknown, on: unknown, now = Date.now()) {
  if (!hnOf(subject)) throw new PointsError("ไม่มี HN", 400);
  if (kind !== "eye" && kind !== "foot") throw new PointsError("ไม่รู้จักรายการนี้");
  const today = bangkokToday(now);
  const cfg = await pointsConfig();
  if (today < cfg.startOn) throw new PointsError("ยังไม่ถึงวันเริ่มนับแต้ม");
  const year = Number(today.slice(0, 4));
  const ref = `${kind}:${year}`;
  if (on === false) { await db().from("hb_points").delete().eq("subject", subject).eq("ref", ref); return; }
  const flags = await flagsOf(subject);
  if (!flags.dm && !flags.htn) throw new PointsError("ติ๊กเบาหวานหรือความดันก่อน");
  const { error } = await db().from("hb_points").upsert({ subject, rule: kind, ref, pts: cfg.pts[kind], earned_on: today, year, staff_id: staffId }, { onConflict: "subject,ref", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  await syncPoints(subject, now).catch(() => undefined);
}

/** ปรับแต้มเอง ต้องมีเหตุผล · ยอดห้ามติดลบ */
export async function adjustPoints(subject: string, staffId: string, b: Record<string, unknown>, now = Date.now()) {
  if (!hnOf(subject)) throw new PointsError("ไม่มี HN", 400);
  const pts = Math.round(Number(b.pts));
  const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 200) : "";
  if (!Number.isFinite(pts) || pts === 0 || Math.abs(pts) > 10000) throw new PointsError("ใส่จำนวนแต้ม (บวกหรือลบ)");
  if (!reason) throw new PointsError("ใส่เหตุผล");
  const today = bangkokToday(now);
  const year = Number(today.slice(0, 4));
  if (pts < 0 && (await pointsBalanceRaw(subject, year)) + pts < 0) throw new PointsError("หักเกินแต้มที่มี");
  const { error } = await db().from("hb_points").insert({ subject, rule: "adjust", ref: `adjust:${crypto.randomUUID()}`, pts, earned_on: today, year, note: reason, staff_id: staffId });
  if (error) throw new Error(error.message);
}
