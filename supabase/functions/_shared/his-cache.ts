// cache ข้อมูลจาก iService ใน DocDesk ใช้ตอน iService ล่ม (เขียนด้วย service role อ่านได้เฉพาะเจ้าหน้าที่ ไม่ส่งเข้า AI)
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Visit } from "./iservice.ts";
import type { DrugRow } from "./his-records.ts";

/** เก็บ 1 ปี: ใช้เป็นประวัติการมาตรวจในกล่องข้อมูลลูกค้าด้วย */
export const VISIT_RETENTION_DAYS = 365;

export async function saveVisits(db: SupabaseClient, visits: Visit[]) {
  const rows = visits.filter((v) => v.vn && v.hn).map((v) => ({
    vn: v.vn, hn: v.hn.trim(), patient_name: v.name || null, visit_date: v.date, visit_time: v.time || null,
    doctor_name: v.doctor.replace(/\s+/g, " ").trim() || null, fetched_at: new Date().toISOString(),
    // ค่าว่าง = ไม่เขียนทับของเดิม
    ...(v.rights ? { rights: v.rights.trim() } : {}),
    ...(v.diagnosis ? { diagnosis: v.diagnosis.trim() } : {}),
    ...(v.age != null ? { age_y: v.age } : {}),
    ...vitalsColumns(v),
  }));
  if (!rows.length) return;
  const { error } = await db.from("his_visit_cache").upsert(rows, { onConflict: "vn" });
  if (error) console.error("visit cache failed", error.code);
  await saveClinicBp(db, visits);
  await touchProviders(db, rows.map((r) => r.doctor_name));
}

const inRange = (n: number | null | undefined, lo: number, hi: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;

/** ค่าที่คลินิกวัดของ visit → คอลัมน์ใน cache · ค่าที่ไม่มี/ผิดช่วงไม่ถูกเขียน (ไม่ทับของเดิมด้วยค่าว่าง) */
export function vitalsColumns(v: Visit): Record<string, number> {
  const bpOk = inRange(v.bps, 50, 260) && inRange(v.bpd, 30, 180) && v.bpd < v.bps;
  return {
    ...(bpOk ? { bps: v.bps as number, bpd: v.bpd as number } : {}),
    ...(inRange(v.temp, 30, 45) ? { temp: Math.round(v.temp * 10) / 10 } : {}),
    ...(inRange(v.bw, 2, 400) ? { bw: Math.round(v.bw * 10) / 10 } : {}),
    ...(inRange(v.bmi, 5, 100) ? { bmi: Math.round(v.bmi * 10) / 10 } : {}),
  };
}

/** ความดันที่คลินิกวัด → สมุดสุขภาพ (hb_vitals source clinic) · 1 แถวต่อ VN ไม่ซ้ำ · เวลาใช้เวลาเปิด visit */
export async function saveClinicBp(db: SupabaseClient, visits: Visit[]): Promise<number> {
  const rows = visits.filter((v) => v.vn && v.hn && v.date && "bps" in vitalsColumns(v)).map((v) => ({
    subject: `hn:${v.hn.trim()}`, kind: "bp", sys: v.bps, dia: v.bpd, source: "clinic", vn: v.vn,
    measured_at: `${v.date}T${/^\d{2}:\d{2}/.test(v.time) ? v.time.slice(0, 5) : "08:00"}:00+07:00`, created_by: "iservice",
  }));
  let saved = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const { error } = await db.from("hb_vitals").upsert(chunk, { onConflict: "vn,kind" });
    if (error) { console.error("clinic bp failed", error.code); continue; }
    saved += chunk.length;
  }
  return saved;
}

/** ชื่อแพทย์ที่พบใน visit → ตาราง providers (ตัวเลือก "ผู้นัด") ทำความสะอาด/รวมซ้ำในฐานข้อมูล */
export async function touchProviders(db: SupabaseClient, names: (string | null)[]) {
  const list = [...new Set(names.map((n) => (n ?? "").replace(/\s+/g, " ").trim()).filter(Boolean))];
  if (!list.length) return;
  const { error } = await db.rpc("touch_providers", { p_names: list });
  if (error) console.error("providers update failed", error.code);
}

export async function cachedVisits(db: SupabaseClient, date: string): Promise<{ visits: Visit[]; at: string | null }> {
  const { data } = await db.from("his_visit_cache").select("vn, hn, patient_name, visit_date, visit_time, doctor_name, fetched_at").eq("visit_date", date);
  const rows = (data ?? []) as { vn: string; hn: string; patient_name: string | null; visit_date: string; visit_time: string | null; doctor_name: string | null; fetched_at: string }[];
  const at = rows.reduce<string | null>((m, r) => (!m || r.fetched_at > m ? r.fetched_at : m), null);
  return {
    at,
    visits: rows.map((r) => ({ hn: r.hn, name: r.patient_name ?? "", doctor: r.doctor_name ?? "", time: r.visit_time ?? "", phone: "", seq: 0, vn: r.vn, date: r.visit_date })),
  };
}

/** ลบ visit และยาเก่ากว่า VISIT_RETENTION_DAYS */
export async function pruneVisits(db: SupabaseClient, today: string) {
  const cutoff = new Date(Date.parse(`${today}T12:00:00Z`) - VISIT_RETENTION_DAYS * 86_400_000).toISOString().slice(0, 10);
  await db.from("his_visit_cache").delete().lt("visit_date", cutoff);
  await db.from("his_visit_drug_cache").delete().lt("visit_date", cutoff);
}

/** ยาที่ได้ต่อครั้ง (vn + icode) เขียนทับรายการเดิมของ VN นั้นด้วยค่าล่าสุดจาก iService */
export async function saveDrugs(db: SupabaseClient, drugs: DrugRow[]): Promise<number> {
  const rows = drugs.filter((d) => d.vn && d.icode && d.visit_date).map((d) => ({ ...d, fetched_at: new Date().toISOString() }));
  let saved = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const { error } = await db.from("his_visit_drug_cache").upsert(chunk, { onConflict: "vn,icode" });
    if (error) { console.error("drug cache failed", error.code); continue; }
    saved += chunk.length;
  }
  return saved;
}

/** เติมการวินิจฉัยย้อนหลังให้ visit ที่อยู่ใน cache แล้ว · ไม่เขียนทับค่าที่มีอยู่ */
export async function fillMissingDiagnosis(db: SupabaseClient, visits: Visit[]): Promise<number> {
  const withDx = visits.filter((v) => v.vn && v.diagnosis);
  if (!withDx.length) return 0;
  let updated = 0;
  for (let i = 0; i < withDx.length; i += 500) {
    const chunk = withDx.slice(i, i + 500);
    const { data } = await db.from("his_visit_cache").select("vn").in("vn", chunk.map((v) => v.vn)).is("diagnosis", null);
    const missing = new Set(((data ?? []) as { vn: string }[]).map((r) => r.vn));
    for (const v of chunk) {
      if (!missing.has(v.vn)) continue;
      const { error } = await db.from("his_visit_cache").update({ diagnosis: v.diagnosis!.trim() }).eq("vn", v.vn).is("diagnosis", null);
      if (!error) updated++;
    }
  }
  return updated;
}

export interface VaccineIn { subject: string; name: string; given_on: string; vn: string; icode: string }
export interface VaccineExisting { subject: string; name: string; given_on: string; vn: string | null; icode: string | null }

/**
 * เข็มที่มาจาก iService → แถวที่จะเขียน: ข้ามเข็มที่มีแล้ว (VN+ยาเดียวกัน หรือเจ้าหน้าที่บันทึกวันเดียวกัน)
 * เลขเข็ม = ลำดับตามวันที่ฉีดของวัคซีนชื่อเดียวกันของคนเดียวกัน (นับรวมเข็มเดิม ไม่แก้เลขของเข็มเดิม)
 */
export function planVaccines(existing: VaccineExisting[], incoming: VaccineIn[]): (VaccineIn & { dose_no: number })[] {
  const has = new Set(existing.map((e) => `${e.vn ?? ""}|${e.icode ?? ""}`));
  const sameDay = new Set(existing.map((e) => `${e.subject}|${e.name}|${e.given_on}`));
  const fresh: VaccineIn[] = [];
  const seen = new Set<string>();
  for (const v of incoming) {
    const k = `${v.vn}|${v.icode}`;
    if (has.has(k) || seen.has(k) || sameDay.has(`${v.subject}|${v.name}|${v.given_on}`)) continue;
    seen.add(k);
    fresh.push(v);
  }
  return fresh.map((v) => {
    const before = [...existing.filter((e) => e.subject === v.subject && e.name === v.name && e.given_on <= v.given_on),
      ...fresh.filter((f) => f.subject === v.subject && f.name === v.name && (f.given_on < v.given_on || (f.given_on === v.given_on && f.vn < v.vn)))];
    return { ...v, dose_no: before.length + 1 };
  });
}

/** วัคซีนจากรายการยาที่จ่าย (รหัสยาตั้งใน ตั้งค่า > สมุดสุขภาพ) → hb_vaccines source clinic · ไม่มีรหัส = ไม่ทำอะไร */
export async function syncClinicVaccines(db: SupabaseClient, drugs: DrugRow[]): Promise<number> {
  const { data: set } = await db.from("settings").select("value").eq("key", "health_book_vaccine_codes").maybeSingle();
  const codes = new Map<string, string>();
  for (const c of Array.isArray((set as { value?: unknown } | null)?.value) ? ((set as { value: { icode?: unknown; name?: unknown }[] }).value) : []) {
    if (typeof c?.icode === "string" && typeof c?.name === "string" && c.icode && c.name) codes.set(c.icode, c.name);
  }
  const vac = drugs.filter((d) => d.vn && d.visit_date && codes.has(d.icode));
  if (!vac.length) return 0;
  const vns = [...new Set(vac.map((d) => d.vn))];
  const hnOf = new Map<string, string>();
  for (let i = 0; i < vns.length; i += 200) {
    const { data } = await db.from("his_visit_cache").select("vn, hn").in("vn", vns.slice(i, i + 200));
    for (const r of (data ?? []) as { vn: string; hn: string }[]) hnOf.set(r.vn, r.hn.trim());
  }
  const incoming: VaccineIn[] = vac.filter((d) => hnOf.has(d.vn)).map((d) => ({ subject: `hn:${hnOf.get(d.vn)}`, name: codes.get(d.icode)!, given_on: d.visit_date, vn: d.vn, icode: d.icode }));
  if (!incoming.length) return 0;
  const subjects = [...new Set(incoming.map((v) => v.subject))];
  const existing: VaccineExisting[] = [];
  for (let i = 0; i < subjects.length; i += 100) {
    const { data } = await db.from("hb_vaccines").select("subject, name, given_on, vn, icode").in("subject", subjects.slice(i, i + 100));
    existing.push(...((data ?? []) as VaccineExisting[]));
  }
  const rows = planVaccines(existing, incoming).map((v) => ({ subject: v.subject, name: v.name, dose_no: v.dose_no, given_on: v.given_on, source: "clinic", vn: v.vn, icode: v.icode, created_by: "iservice" }));
  let saved = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const { error } = await db.from("hb_vaccines").upsert(chunk, { onConflict: "vn,icode", ignoreDuplicates: true });
    if (error) { console.error("clinic vaccine failed", error.code); continue; }
    saved += chunk.length;
  }
  return saved;
}
