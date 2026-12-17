// ไคลเอนต์ iService (HIS) ใช้ใน Edge Function เท่านั้น รหัสผ่านอยู่ใน Supabase secrets ไม่ถึงเบราว์เซอร์
// secrets: ISERVICE_USERNAME, ISERVICE_PASSWORD, ISERVICE_CIS_CODE
//
// ovst_list ยืนยันกับระบบจริงแล้ว ค้นคนไข้รายคนใช้ list_patient (HN 9 หลัก หรือเบอร์) ค้นด้วยชื่อไม่ได้
// จึงอ่านแบบยืดหยุ่น (หา array แรกในคำตอบ และลองชื่อ field หลายแบบ) ตรวจกับข้อมูลจริงก่อนใช้งาน

import { drugsFromSummary, formatDiagnosis, summaryRows, type DrugRow } from "./his-records.ts";

const BASE = "https://iservice.ehp.co.th";
const TOKEN_TTL_MS = 20 * 60_000;

let cached: { token: string; at: number } | null = null;

function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`ยังไม่ได้ตั้ง secret ${name}`);
  return v;
}

export const cisCode = () => env("ISERVICE_CIS_CODE");

async function login(): Promise<string> {
  const res = await fetch(`${BASE}/api/v1/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: env("ISERVICE_USERNAME"), password: env("ISERVICE_PASSWORD"), ip: "0.0.0.0" }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`iService login ${res.status}`);
  const j = await res.json() as Record<string, unknown>;
  const data = (j.data ?? {}) as Record<string, unknown>;
  const token = (j.local_token ?? data.local_token ?? j.token ?? data.token) as string | undefined;
  if (!token) throw new Error("iService login: ไม่มี local_token ในคำตอบ");
  cached = { token, at: Date.now() };
  return token;
}

/** GET พร้อม token ถ้า token หมดอายุ (401) login ใหม่หนึ่งครั้ง */
export async function iserviceGet(path: string, params: Record<string, string>): Promise<unknown> {
  const qs = new URLSearchParams({ cis_code: cisCode(), ...params }).toString();
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = cached && Date.now() - cached.at < TOKEN_TTL_MS && attempt === 0 ? cached.token : await login();
    const res = await fetch(`${BASE}${path}?${qs}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401 && attempt === 0) { cached = null; continue; }
    if (!res.ok) throw new Error(`iService ${path} ${res.status}`);
    return res.json();
  }
  throw new Error(`iService ${path}: login ไม่สำเร็จ`);
}

/** POST JSON พร้อม token (เช่น /api/report/v1/summary_drug ที่ระบบจัดซื้อยาใช้) ใส่ cis_code ให้เอง · 401 = login ใหม่หนึ่งครั้ง */
export async function iservicePost(path: string, body: Record<string, unknown>): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = cached && Date.now() - cached.at < TOKEN_TTL_MS && attempt === 0 ? cached.token : await login();
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ cis_code: cisCode(), ...body }),
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 401 && attempt === 0) { cached = null; continue; }
    if (!res.ok) throw new Error(`iService ${path} ${res.status}`);
    return res.json();
  }
  throw new Error(`iService ${path}: login ไม่สำเร็จ`);
}

const hasHn = (o: Record<string, unknown>) => Object.keys(o).some((k) => k.toLowerCase() === "hn");

/**
 * รายการคนไข้ในคำตอบ: ทุก object ที่มี field hn ไม่ว่าจะซ้อนลึกแค่ไหน
 * รองรับ [] | {data: []} | {data: {days: [{times: [{appointments: []}]}]}}
 */
export function rowsOf(json: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 8 || v == null || typeof v !== "object") return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    const o = v as Record<string, unknown>;
    if (hasHn(o)) { out.push(o); return; }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  walk(json, 0);
  return out;
}

/** โครงสร้างคำตอบ (ชื่อ key และขนาด array เท่านั้น ไม่มีค่าข้อมูลคนไข้) */
function shapeOf(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) return depth > 3 ? `array(${v.length})` : { array: v.length, first: v.length ? shapeOf(v[0], depth + 1) : null };
  if (v && typeof v === "object") {
    if (depth > 3) return "object";
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, x && typeof x === "object" ? shapeOf(x, depth + 1) : typeof x]));
  }
  return typeof v;
}

/** ตรวจการเชื่อม iService ทีละขั้น ไม่คืนค่าลับหรือข้อมูลคนไข้ */
export async function diagnose(date: string, q = "") {
  const secrets = Object.fromEntries(["ISERVICE_USERNAME", "ISERVICE_PASSWORD", "ISERVICE_CIS_CODE"].map((n) => [n, !!Deno.env.get(n)]));
  const out: Record<string, unknown> = { date, secrets };
  if (Object.values(secrets).some((v) => !v)) return out;
  try {
    const res = await fetch(`${BASE}/api/v1/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: env("ISERVICE_USERNAME"), password: env("ISERVICE_PASSWORD"), ip: "0.0.0.0" }),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let j: Record<string, unknown> = {};
    try { j = JSON.parse(text); } catch { /* ไม่ใช่ JSON */ }
    const data = (j.data ?? {}) as Record<string, unknown>;
    const tokenAt = j.local_token ? "local_token" : data.local_token ? "data.local_token" : j.token ? "token" : data.token ? "data.token" : null;
    out.login = { status: res.status, json: !!Object.keys(j).length, shape: shapeOf(j), tokenAt, message: typeof j.message === "string" ? j.message.slice(0, 200) : undefined };
    if (!tokenAt) return out;
    const token = (j.local_token ?? data.local_token ?? j.token ?? data.token) as string;
    const qs = new URLSearchParams({ cis_code: cisCode(), date_start: date, date_end: date }).toString();
    const r2 = await fetch(`${BASE}/api/ovst/v1/ovst_list?${qs}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    const t2 = await r2.text();
    let j2: unknown = null;
    try { j2 = JSON.parse(t2); } catch { /* ไม่ใช่ JSON */ }
    const rows = rowsOf(j2);
    out.ovst_list = {
      status: r2.status, json: j2 !== null, shape: shapeOf(j2), rows: rows.length,
      rowKeys: rows[0] ? Object.keys(rows[0]) : [],
      parsed: rows.slice(0, 50).map(toVisit).filter((v) => v.hn).length,
      sampleHasName: rows[0] ? !!toVisit(rows[0]).name : null,
      sampleHasDoctor: rows[0] ? !!toVisit(rows[0]).doctor : null,
      sampleHasTime: rows[0] ? !!toVisit(rows[0]).time : null,
      // รูปแบบเท่านั้น ไม่มีค่าจริง
      vsttimeFilled: rows.filter((r) => String(r.vsttime ?? "").trim()).length,
      vnPattern: [...new Set(rows.map((r) => String(r.vn ?? "").replace(/\d/g, "9")))].slice(0, 3),
      vstdatePattern: [...new Set(rows.map((r) => String(r.vstdate ?? "").replace(/\d/g, "9")))].slice(0, 3),
      vnTimeParsed: rows.filter((r) => timeFromVn(String(r.vn ?? ""), String(r.vstdate ?? "").slice(0, 10))).length,
      vnTimes: rows.map((r) => timeFromVn(String(r.vn ?? ""), String(r.vstdate ?? "").slice(0, 10))).filter(Boolean).slice(0, 5),
      message: j2 && typeof j2 === "object" && typeof (j2 as Record<string, unknown>).message === "string" ? ((j2 as Record<string, unknown>).message as string).slice(0, 200) : undefined,
    };
  } catch (e) {
    out.error = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  }
  return out;
}

const pick = (r: Record<string, unknown>, keys: string[]): string => {
  for (const k of keys) {
    const v = r[k] ?? r[k.toUpperCase()] ?? r[k.toLowerCase()];
    if (v != null && String(v).trim()) return String(v).trim();
  }
  return "";
};

export interface Visit { hn: string; name: string; doctor: string; time: string; phone: string; seq: number; vn: string; date: string; rights?: string; diagnosis?: string; age?: number | null; bps?: number | null; bpd?: number | null; temp?: number | null; bw?: number | null; bmi?: number | null }
export interface Patient { hn: string; name: string; phone: string }

/**
 * VN ของ HOSxP รูปแบบ YYMMDDhhmmss (ปี พ.ศ. 2 หลัก) เช่น 691109075500 → 07:55
 * ใช้เมื่อ ovst_list ไม่มีเวลา ตรวจว่าวันที่ใน VN ตรงกับวันที่ visit ก่อนเชื่อ
 */
export function timeFromVn(vn: string, visitDate?: string): string {
  const m = vn.trim().match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!m) return "";
  const [, yy, mo, dd, hh, mi] = m;
  if (Number(hh) > 23 || Number(mi) > 59 || Number(mo) < 1 || Number(mo) > 12) return "";
  if (visitDate && /^\d{4}-\d{2}-\d{2}$/.test(visitDate)) {
    const be = String(Number(visitDate.slice(0, 4)) + 543).slice(2);
    if (be !== yy || visitDate.slice(5, 7) !== mo || visitDate.slice(8, 10) !== dd) return "";
  }
  return `${hh}:${mi}`;
}

/** ค่าตัวเลขจาก ovst_list (ว่าง/ศูนย์/ไม่ใช่ตัวเลข = null) */
const numOf = (r: Record<string, unknown>, keys: string[]): number | null => {
  const t = pick(r, keys);
  const n = t === "" ? NaN : Number(t.replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function toVisit(r: Record<string, unknown>): Visit {
  return {
    hn: pick(r, ["hn"]),
    name: pick(r, ["pt_name", "patient", "patient_name", "NAMESS", "fullname", "full_name", "ptname", "name"]),
    // ovst_list ของ iService ใช้ doctor_dx (แพทย์ผู้ตรวจ)
    doctor: pick(r, ["doctor_dx", "doctor", "doctor_name", "doctorname", "dr_name", "dname", "provider"]),
    // vsttime อาจว่าง ไม่ใช้ vstdate แทนเพราะเป็นวันที่ ไม่ใช่เวลา
    time: pick(r, ["vsttime", "visit_time", "time", "vn_time", "regist_time"]) || timeFromVn(pick(r, ["vn"]), pick(r, ["vstdate"]).slice(0, 10)),
    // ลำดับคิวของวัน ใช้เรียงเมื่อไม่มีเวลา
    seq: Number(pick(r, ["oqueue", "no"])) || 0,
    vn: pick(r, ["vn"]),
    date: pick(r, ["vstdate"]).slice(0, 10),
    phone: pick(r, ["mobile_phone_number", "phone", "mobile", "tel"]),
    // ประวัติในกล่องข้อมูลลูกค้า (ไม่ส่งให้ AI)
    rights: pick(r, ["ptt_name", "pttype_name"]),
    // ovst_list: pdx = รหัส ICD-10 · dx_name = ชื่อโรค (ตรวจกับข้อมูลจริง) → "K30 Functional dyspepsia" / รหัสอย่างเดียว
    diagnosis: formatDiagnosis(pick(r, ["pdx", "icd10", "pdx_code"]), pick(r, ["dx_name", "pdx_name", "diag_name"])),
    age: Number.isFinite(Number(pick(r, ["age_y"]))) && pick(r, ["age_y"]) !== "" ? Number(pick(r, ["age_y"])) : null,
    // สัญญาณชีพที่คลินิกวัด (ovst_list: BPS/BPD/Temperature/BW/BMI)
    bps: numOf(r, ["bps", "sbp"]),
    bpd: numOf(r, ["bpd", "dbp"]),
    temp: numOf(r, ["temperature", "temp", "bt"]),
    bw: numOf(r, ["bw", "weight"]),
    bmi: numOf(r, ["bmi"]),
  };
}

export const bangkokToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function visitsOn(date: string): Promise<Visit[]> {
  return visitsBetween(date, date);
}

/** visit ช่วงวันที่ (ovst_list รับ date_start/date_end) */
export async function visitsBetween(from: string, to: string): Promise<Visit[]> {
  const json = await iserviceGet("/api/ovst/v1/ovst_list", { date_start: from, date_end: to });
  return rowsOf(json).map(toVisit).filter((v) => v.hn).map((v) => ({ ...v, date: v.date || from }));
}

/** ยาที่จ่ายต่อ VN ช่วงวันที่ (summary_drug: POST แบบเดียวกับระบบจัดซื้อยา sync-drug-usage) */
export async function drugsBetween(from: string, to: string): Promise<DrugRow[]> {
  return drugsFromSummary(summaryRows(await iservicePost("/api/report/v1/summary_drug", { date_start: from, date_end: to })));
}

/** iService ช้าเกินกำหนด ถือว่าล่ม ใช้ cache แทน */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const digits = (s: string) => s.replace(/\D/g, "");

/** HN ของ iService เป็นตัวเลข 9 หลักเติม 0 ข้างหน้า (4714 → 000004714) */
export const padHn = (hn: string) => digits(hn).padStart(9, "0");

/**
 * ค้นคนไข้รายคน: GET /api/report/v1/list_patient?hn=&cid=&phone=&cis_code=
 * ใส่ hn หรือ phone อย่างใดอย่างหนึ่ง ค้นด้วยชื่อไม่ได้ ไม่เก็บและไม่ส่ง cid ออกไป
 */
export async function listPatient(by: { hn?: string; phone?: string }): Promise<Patient[]> {
  const json = await iserviceGet("/api/report/v1/list_patient", {
    hn: by.hn ? padHn(by.hn) : "", cid: "", phone: by.phone ? digits(by.phone) : "",
  }) as { data?: { patient?: Record<string, unknown>[] } };
  const rows = Array.isArray(json?.data?.patient) ? json.data!.patient! : rowsOf(json);
  return rows.map((r) => ({ hn: pick(r, ["hn"]), name: pick(r, ["name", "pt_name", "NAMESS"]), phone: pick(r, ["phone", "mobile_phone_number"]) }))
    .filter((p) => p.hn);
}

export type SearchKind = "hn" | "phone" | "hn_or_phone" | "name";

/**
 * แยกสิ่งที่พิมพ์ในช่องค้นหา
 * ตัวเลขล้วน ≤ 9 หลัก = HN, 9–10 หลักขึ้นต้น 0 หรือมีขีด = เบอร์, 9 หลักขึ้นต้น 0 = ลองทั้งสอง, มีตัวอักษร = ชื่อ
 */
export function classifySearch(q: string): { kind: SearchKind; value: string } | null {
  const t = q.trim();
  if (!t) return null;
  if (/[^\d\s-]/.test(t)) return { kind: "name", value: t };
  const d = digits(t);
  if (!d) return null;
  const dashed = /[\s-]/.test(t);
  if (dashed || (d.length === 10 && d.startsWith("0"))) return d.length >= 9 && d.startsWith("0") ? { kind: "phone", value: d } : null;
  if (d.length === 9 && d.startsWith("0")) return { kind: "hn_or_phone", value: d };
  if (d.length <= 9) return { kind: "hn", value: d };
  return null;
}

/** ชื่อสำหรับเทียบ: ตัดคำนำหน้า ช่องว่าง และวรรณยุกต์ที่พิมพ์ต่างกันไม่ได้ (คงตัวอักษรไว้) */
const TITLES = /^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|เด็กชาย|เด็กหญิง|mr\.?|mrs\.?|ms\.?|miss)\s*/i;
export function normalizeName(name: string): string {
  return name.trim().replace(TITLES, "").replace(/[\s.]+/g, "").toLowerCase();
}

export const samePhone = (a: string, b: string) => !!digits(a) && digits(a).slice(-9) === digits(b).slice(-9);
