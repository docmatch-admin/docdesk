// ดึงผลแล็บเก่ารายคน: ผลก่อนเริ่มระบบ (LN < LAB_NOTIFY_FROM_LN) ที่รอบดึงอัตโนมัติไม่นำเข้า · อ่านอย่างเดียวจากระบบแล็บ
// ไม่ส่ง LINE (notify_status = skipped) · แถวถูกผูกกับคนไข้หลังอ่านค่าแล้วเท่านั้น → ผลที่พบโรคถูกพักให้แพทย์ก่อนคนไข้จะเห็น
import { BmlError, bmlEnabled, bmlLabPdf, bmlListLabs, sameCursor, type BmlCursor } from "./bml-client";
import { bmlTime, LAB_BUCKET, labBeforeStart, labDay, oldLabMatch, versionOf } from "./lab-results-rules";
import { LabError } from "./lab-results-store";
import { nameCheck } from "./lab-values-rules";
import { extractLabValues, recheckLabVerdict, type ExtractDeps } from "./lab-values-store";
import { hnVariants, normalizeHn, upsertPatient } from "./patient-link-store";
import { supabaseAdmin } from "./supabase/admin";

/** เวลาไล่รายการต่อ 1 คำขอ (route มี 60 วินาที) ยังไม่ครบ = คืน next ให้หน้าเว็บเรียกต่อ */
const SCAN_BUDGET_MS = 20_000;
const MAX_FILES_PER_CALL = 4;

export interface OldLabScan { ids: string[]; found: number; already: number; nameDiff: string[]; next: BmlCursor | null; reached: string | null; from: string }

async function patientInfo(hn: string) {
  const db = supabaseAdmin();
  const vars = hnVariants(hn);
  const [{ data: p }, { data: v }] = await Promise.all([
    db.from("patients").select("hn, full_name").eq("hn", hn).maybeSingle(),
    db.from("his_visit_cache").select("visit_date, patient_name").in("hn", vars).order("visit_date", { ascending: true }),
  ]);
  const visits = (v ?? []) as { visit_date: string; patient_name: string | null }[];
  const full = (p as { full_name: string | null } | null)?.full_name || visits.at(-1)?.patient_name || null;
  return { exists: !!p, saved: (p as { full_name: string | null } | null)?.full_name ?? null, name: full, days: [...new Set(visits.map((x) => x.visit_date))] };
}

/** ไล่รายการของระบบแล็บจากใหม่ไปเก่า จนเลยวันที่คนไข้มาครั้งแรก · เจอแล้วเก็บไฟล์ไว้ (ยังไม่ผูกคนไข้) */
export async function scanOldLabs(rawHn: unknown, rawCursor: unknown, now = Date.now()): Promise<OldLabScan> {
  const hn = normalizeHn(String(rawHn ?? ""));
  if (!hn) throw new LabError("HN ไม่ถูกต้อง");
  if (!bmlEnabled()) throw new LabError("ยังไม่ได้ตั้งค่าการเชื่อมต่อระบบแล็บ", 503);
  const c = (rawCursor && typeof rawCursor === "object" ? rawCursor : null) as { value?: unknown; id?: unknown } | null;
  let cursor: BmlCursor | null = typeof c?.value === "string" && typeof c.id === "string" && !!c.value && !!c.id && c.value.length < 100 && c.id.length < 100 ? { value: c.value, id: c.id } : null;
  const who = await patientInfo(hn);
  const from = who.days[0] ?? new Date(now - 365 * 86_400_000).toISOString().slice(0, 10);
  const db = supabaseAdmin();
  const out: OldLabScan = { ids: [], found: 0, already: 0, nameDiff: [], next: null, reached: null, from };
  const started = Date.now();
  let files = 0;
  try {
    for (;;) {
      const at = cursor;
      const page = await bmlListLabs(cursor);
      for (const it of page.items) {
        const day = labDay(it.order_datetime);
        if (day) out.reached = day;
        if (!labBeforeStart(it.ln)) continue;
        const how = oldLabMatch(it, hn, nameCheck(it.patient_name, who.name), who.days);
        if (!how) continue;
        if (how === "name_diff") { out.nameDiff.push(day ?? "–"); continue; }
        const bmlId = String(it.id ?? "").trim();
        if (!bmlId) continue;
        const { data: had } = await db.from("lab_results").select("id, patient_id, pdf_path").eq("bml_id", bmlId).maybeSingle();
        const row = had as { id: string; patient_id: string | null; pdf_path: string | null } | null;
        if (row?.patient_id) { out.found++; out.already++; continue; }
        // ไฟล์เยอะเกินรอบนี้: หน้าเว็บเรียกต่อจากหน้าเดิม (ที่เก็บแล้วไม่โหลดซ้ำ)
        if (files >= MAX_FILES_PER_CALL) { out.next = at ?? { value: "", id: "" }; return out; }
        out.found++;
        if (row?.pdf_path) { out.ids.push(row.id); continue; }
        files++;
        const version = versionOf(it.current_version_number);
        const path = `${bmlId.replace(/[^\w-]/g, "_")}/v${version}.pdf`;
        const up = await db.storage.from(LAB_BUCKET).upload(path, await bmlLabPdf(bmlId), { contentType: "application/pdf", upsert: true });
        if (up.error) throw new Error(`เก็บไฟล์ไม่สำเร็จ: ${up.error.message}`);
        const { data, error } = await db.from("lab_results").upsert({
          bml_id: bmlId, ln: it.ln ?? null, lis_ln: it.lis_ln ?? null, location_hn: it.location_hn ?? null, hn_extraction_status: it.location_hn_extraction_status ?? null,
          patient_name: it.patient_name ?? null, gender: it.gender ?? null, order_datetime: bmlTime(it.order_datetime), status: it.status ?? null, bml_imported_at: bmlTime(it.imported_at),
          version_number: version, pdf_path: path, pdf_version: version, pdf_error: null, view_count: 0,
          patient_id: null, match_status: "unmatched", notify_status: "skipped", team_notified_version: version, updated_at: new Date().toISOString(),
        }, { onConflict: "bml_id" }).select("id");
        if (error) throw error;
        out.ids.push((data as { id: string }[])[0].id);
      }
      const last = labDay(page.items.at(-1)?.order_datetime);
      if (!page.has_more || !page.next_cursor || sameCursor(page.next_cursor, cursor) || (last && last < from)) return out;
      cursor = page.next_cursor;
      if (Date.now() - started > SCAN_BUDGET_MS) { out.next = cursor; return out; }
    }
  } catch (e) {
    if (e instanceof BmlError) throw new LabError(`ระบบแล็บไม่ตอบ ลองใหม่อีกครั้ง (${e.message})`, 502);
    throw e;
  }
}

/** อ่านค่าของผลที่เก็บไว้ แล้วผูกกับคนไข้ (ตรวจซ้ำที่ server ว่าเป็นของคนนี้จริง) */
export async function finishOldLab(id: unknown, rawHn: unknown, staffId: string, deps: ExtractDeps = {}): Promise<{ date: string | null; values: "done" | "review" | "failed" | null; hold: boolean }> {
  const hn = normalizeHn(String(rawHn ?? ""));
  if (!hn || typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) throw new LabError("ข้อมูลไม่ถูกต้อง");
  const db = supabaseAdmin();
  const { data } = await db.from("lab_results").select("id, ln, patient_id, location_hn, hn_extraction_status, patient_name, order_datetime, values_status").eq("id", id).maybeSingle();
  const r = data as { id: string; ln: string | null; patient_id: string | null; location_hn: string | null; hn_extraction_status: string | null; patient_name: string | null; order_datetime: string | null; values_status: string | null } | null;
  if (!r || !labBeforeStart(r.ln)) throw new LabError("ไม่พบผลแล็บ", 404);
  if (!r.patient_id) {
    const who = await patientInfo(hn);
    const how = oldLabMatch({ location_hn: r.location_hn, location_hn_extraction_status: r.hn_extraction_status, order_datetime: r.order_datetime }, hn, nameCheck(r.patient_name, who.name), who.days);
    if (how !== "hn" && how !== "name") throw new LabError("ผลนี้ไม่ใช่ของคนไข้คนนี้", 409);
    // อ่านค่าก่อนผูก: พบโรค = พักผลไว้ก่อนที่จะขึ้นสมุด
    if (r.values_status == null) await extractLabValues(id, deps);
    if (!who.exists || !who.saved) await upsertPatient({ hn, full_name: who.name });
    const at = new Date().toISOString();
    const { error } = await db.from("lab_results").update({ patient_id: hn, match_status: how === "hn" ? "matched" : "manual", matched_by: staffId, matched_at: at, updated_at: at }).eq("id", id);
    if (error) throw error;
    await recheckLabVerdict(id);
  }
  const { data: fin } = await db.from("lab_results").select("values_status, doctor_hold, doctor_released_at").eq("id", id).maybeSingle();
  const f = fin as { values_status: "done" | "review" | "failed" | null; doctor_hold: boolean | null; doctor_released_at: string | null } | null;
  return { date: labDay(r.order_datetime), values: f?.values_status ?? null, hold: !!f?.doctor_hold && !f.doctor_released_at };
}
