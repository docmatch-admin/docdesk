import { createHash, randomBytes, randomUUID } from "node:crypto";
import { supabaseAdmin } from "./supabase/admin";
import { normalizeHn } from "./patient-link-store";
import { bangkokToday } from "./appointment-rules";

/**
 * วิธีใช้ยาจาก EHP CiS: ส่วนขยายเบราว์เซอร์บนเครื่องหมออ่านตาราง "สั่งยา" แล้วส่งมาที่ /api/rx-capture
 * เก็บตาม HN + วันที่ + ชื่อยา · ตอนอ่านจับคู่กับรายการยาจาก iService (vn + icode) ด้วยชื่อยา
 */
export class RxError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
const db = () => supabaseAdmin();

/** ชื่อยาสำหรับจับคู่: ตัวใหญ่ · ตัดเครื่องหมาย · ช่องว่างเดียว */
export const drugKey = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9ก-๙.%/]+/g, " ").replace(/\s+/g, " ").trim();

/** ชื่อใน CiS ("IBUPROFEN 400 MG TAB") ตรงกับรายการ iService ("IBUPROFEN 400 MG" หน่วย TAB) ไหม */
export function sameDrug(cisKey: string, name: string, unit?: string | null): boolean {
  const k = drugKey(name);
  if (!k || !cisKey) return false;
  if (cisKey === k) return true;
  const u = drugKey(unit);
  if (u && cisKey === `${k} ${u}`) return true;
  // ต่อท้ายด้วยหน่วยคำเดียว (หน่วยใน iService อาจว่างหรือเขียนต่างกัน)
  return cisKey.startsWith(`${k} `) && !cisKey.slice(k.length + 1).includes(" ");
}

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** "25/12/2569" (พ.ศ.) หรือ "25/12/2026" → "2026-12-25" */
export function cisDate(s: unknown): string | null {
  const m = typeof s === "string" ? s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) : null;
  if (!m) return null;
  const y = Number(m[3]) > 2400 ? Number(m[3]) - 543 : Number(m[3]);
  const d = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d ? d : null;
}
const cisTime = (s: unknown) => (typeof s === "string" && /^\d{1,2}:\d{2}$/.test(s.trim()) ? s.trim().padStart(5, "0") : null);
const clean = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

// ---------------------------------------------------------------------------
// เครื่องที่ส่งได้
// ---------------------------------------------------------------------------
export interface RxDevice { id: string; name: string; createdAt: string; lastSeenAt: string | null; lastCount: number | null; revoked: boolean }
export async function listDevices(): Promise<RxDevice[]> {
  const { data } = await db().from("rx_devices").select("id, name, created_at, revoked_at, last_seen_at, last_count").order("created_at");
  return ((data ?? []) as { id: string; name: string; created_at: string; revoked_at: string | null; last_seen_at: string | null; last_count: number | null }[])
    .filter((d) => !d.revoked_at)
    .map((d) => ({ id: d.id, name: d.name, createdAt: d.created_at, lastSeenAt: d.last_seen_at, lastCount: d.last_count, revoked: false }));
}
/** สร้างรหัสเครื่อง: แสดงครั้งเดียว เก็บแค่ hash */
export async function createDevice(name: unknown, staffId: string | null): Promise<{ device: RxDevice; token: string }> {
  const n = clean(name, 60);
  if (!n) throw new RxError("ตั้งชื่อเครื่องก่อน เช่น ห้องตรวจ 1");
  const token = `rx_${randomBytes(24).toString("base64url")}`;
  const { data, error } = await db().from("rx_devices").insert({ id: randomUUID(), name: n, token_hash: hashToken(token), created_by: staffId, created_at: new Date().toISOString() }).select("id, name, created_at").single();
  if (error || !data) throw new RxError("สร้างรหัสเครื่องไม่สำเร็จ", 500);
  const d = data as { id: string; name: string; created_at: string };
  return { device: { id: d.id, name: d.name, createdAt: d.created_at, lastSeenAt: null, lastCount: null, revoked: false }, token };
}
export async function revokeDevice(id: unknown) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new RxError("ไม่พบเครื่องนี้", 404);
  await db().from("rx_devices").update({ revoked_at: new Date().toISOString() }).eq("id", id);
}
export async function deviceOf(req: Request): Promise<{ id: string; name: string }> {
  const t = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!/^rx_[A-Za-z0-9_-]{20,}$/.test(t)) throw new RxError("รหัสเครื่องไม่ถูกต้อง", 401);
  const { data } = await db().from("rx_devices").select("id, name, revoked_at").eq("token_hash", hashToken(t)).maybeSingle();
  const d = data as { id: string; name: string; revoked_at: string | null } | null;
  if (!d || d.revoked_at) throw new RxError("รหัสเครื่องถูกยกเลิกหรือไม่ถูกต้อง", 401);
  return { id: d.id, name: d.name };
}

// ---------------------------------------------------------------------------
// รับจากส่วนขยาย
// ---------------------------------------------------------------------------
/** { hn, date: "25/12/2569", time: "08:10", items: [{ name, usage, qty }] } · ยาที่หายไปจากตาราง (หมอลบ) ลบด้วย */
export async function captureRx(deviceId: string, body: unknown, now = Date.now()): Promise<{ saved: number; hn: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const hn = normalizeHn(typeof b.hn === "string" ? b.hn.replace(/\D/g, "").replace(/^0+(?=\d{9})/, "") : null);
  const day = cisDate(b.date);
  if (!hn || !day) throw new RxError("ไม่มี HN หรือวันที่รับบริการ");
  // กันข้อมูลผิดวัน: รับเฉพาะ visit ภายใน 3 วันที่ผ่านมา
  const today = bangkokToday(now);
  if (day > today || Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`) > 3 * 86400_000) throw new RxError("วันที่รับบริการไม่ใช่ช่วงนี้");
  const time = cisTime(b.time);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60).flatMap((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const name = clean(o.name, 200), usage = clean(o.usage, 400).replace(/^#\s*/, "");
    const key = drugKey(name);
    return key && usage ? [{ key, name, usage, qty: clean(o.qty, 20) || null }] : [];
  });
  const at = new Date(now).toISOString();
  const seen = new Set<string>();
  const rows = items.filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)))
    .map((i) => ({ hn, visit_date: day, visit_time: time, drug_key: i.key, drug_name: i.name, usage_text: i.usage, qty: i.qty, device_id: deviceId, captured_at: at }));
  if (rows.length) {
    const { error } = await db().from("his_rx_usage").upsert(rows, { onConflict: "hn,visit_date,drug_key" });
    if (error) throw new RxError("บันทึกไม่สำเร็จ", 500);
  }
  // หมอลบยาออกจากใบสั่ง: ลบวิธีใช้ของยานั้น (เฉพาะ visit เดียวกัน)
  const { data: old } = await db().from("his_rx_usage").select("drug_key, visit_time").eq("hn", hn).eq("visit_date", day);
  const gone = ((old ?? []) as { drug_key: string; visit_time: string | null }[]).filter((o) => !seen.has(o.drug_key) && (o.visit_time ?? null) === time).map((o) => o.drug_key);
  if (gone.length) await db().from("his_rx_usage").delete().eq("hn", hn).eq("visit_date", day).in("drug_key", gone);
  await db().from("rx_devices").update({ last_seen_at: at, last_count: rows.length }).eq("id", deviceId);
  return { saved: rows.length, hn };
}

// ---------------------------------------------------------------------------
// อ่าน: วิธีใช้ของรายการยาจาก iService
// ---------------------------------------------------------------------------
export interface RxLineRef { vn: string; icode: string; drug_name: string; unit?: string | null }
/** key = `${vn}|${icode}` → วิธีใช้ที่หมอสั่ง */
type RxVisit = { vn: string; hn: string; visit_date: string; visit_time: string | null };
export async function rxUsageFor(lines: RxLineRef[], known?: RxVisit[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const vns = [...new Set(lines.map((l) => l.vn))];
  if (!vns.length) return out;
  // ผู้เรียกมี visit อยู่แล้ว = ไม่ต้องอ่านซ้ำ
  const vs = known ?? (await db().from("his_visit_cache").select("vn, hn, visit_date, visit_time").in("vn", vns)).data;
  const visits = ((vs ?? []) as RxVisit[])
    .map((v) => ({ ...v, hn: normalizeHn(v.hn) })).filter((v): v is typeof v & { hn: string } => !!v.hn);
  if (!visits.length) return out;
  type RxRow = { hn: string; visit_date: string; visit_time: string | null; drug_key: string; usage_text: string };
  const hns = [...new Set(visits.map((v) => v.hn))], days = [...new Set(visits.map((v) => v.visit_date))].sort();
  const rows: RxRow[] = [];
  for (let a = 0; ; a += 1000) {
    let q = db().from("his_rx_usage").select("hn, visit_date, visit_time, drug_key, usage_text").gte("visit_date", days[0]).lte("visit_date", days[days.length - 1]);
    if (hns.length <= 100) q = q.in("hn", hns);
    const { data } = await q.order("visit_date").order("hn").order("drug_key").range(a, a + 999);
    rows.push(...((data ?? []) as RxRow[]));
    if ((data ?? []).length < 1000) break;
  }
  if (!rows.length) return out;
  const byDay = new Map<string, RxRow[]>();
  for (const r of rows) { const k = `${r.hn}|${r.visit_date}`; (byDay.get(k) ?? byDay.set(k, []).get(k)!).push(r); }
  const byVn = new Map(visits.map((v) => [v.vn, v]));
  for (const l of lines) {
    const v = byVn.get(l.vn);
    if (!v) continue;
    const same = (byDay.get(`${v.hn}|${v.visit_date}`) ?? []).filter((r) => sameDrug(r.drug_key, l.drug_name, l.unit));
    // วันเดียวกันมาหลาย visit: เลือกที่เวลาตรงกัน
    const hit = same.find((r) => r.visit_time && v.visit_time && v.visit_time.slice(0, 5) === r.visit_time) ?? (same.length === 1 || !same.some((r) => r.visit_time) ? same[0] : same.find((r) => !r.visit_time));
    if (hit) out.set(`${l.vn}|${l.icode}`, hit.usage_text);
  }
  return out;
}

/** เติม usage_text ของแถว his_visit_drug_cache จากที่หมอสั่ง (ว่างอยู่ = iService ไม่ส่งมา) */
export async function withRxUsage<T extends { vn: string; icode: string; drug_name: string; unit: string | null; usage_text: string | null }>(rows: T[], visits?: RxVisit[]): Promise<(T & { from_rx?: boolean })[]> {
  const rx = await rxUsageFor(rows, visits).catch(() => new Map<string, string>());
  // ที่หมอสั่งใน EHP มาก่อน · from_rx = ได้จากหมอจริง (ระบบลงสมุดให้เองได้)
  return rx.size ? rows.map((r) => { const u = rx.get(`${r.vn}|${r.icode}`); return u ? { ...r, usage_text: u, from_rx: true } : r; }) : rows;
}

/** วันนี้มีเครื่องที่ตั้งไว้แต่ยังไม่ส่งมาเลย (เครื่องหมออาจปิดส่วนขยาย) */
export async function rxQuietToday(now = Date.now()): Promise<boolean> {
  const devices = await listDevices().catch(() => []);
  if (!devices.length) return false;
  const today = bangkokToday(now);
  return !devices.some((d) => d.lastSeenAt && bangkokToday(Date.parse(d.lastSeenAt)) === today);
}
