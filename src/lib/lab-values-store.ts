// อ่านค่าผลแล็บจากภาพ PDF → lab_result_values · ขึ้นสมุดสุขภาพทันทีเมื่อ HN/ชื่อตรง · เจ้าหน้าที่แก้ไขได้
// ส่งให้ AI เฉพาะภาพตารางค่า (ปิดกรอบชื่อ/HN ด้วย sharp ก่อน) · ค่าใช้จ่ายบันทึกใน llm usage
import sharp from "sharp";
import { levelRank } from "./health-book-rules";
import { openai } from "./ai";
import { modelFor } from "./ai-models";
import { adjustForUnsupported, chatParams, parseJsonReply, unsupportedParam } from "./ai-params";
import { LAB_BUCKET } from "./lab-results-rules";
import {
  autoApprove, extractJpegs, levelOf, maskRect, normalizeFlag, parseModelRows, parseNumber, sectionsOf, trendable, isStdTest,
  VISION_PROMPT, VISION_SYSTEM, type LabFlag, type LabLevel, type LabValueRow,
} from "./lab-values-rules";
import { recordLlmUsage } from "./llm-usage";
import { diseaseFound, labLevel, stdKind } from "./lab-advice";
import { supabaseAdmin } from "./supabase/admin";
import { hnVariants } from "./patient-link-store";

export class LabValuesError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.name = "LabValuesError"; this.status = status; }
}

export interface VisionResult { json: unknown; model: string; input: number; output: number }
export interface ExtractDeps {
  download?: (path: string) => Promise<Buffer>;
  /** รับภาพ JPEG ที่ปิดชื่อแล้ว (base64) คืนค่าที่อ่านได้ */
  vision?: (jpegBase64: string) => Promise<VisionResult>;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const MAX_PAGES = 6;

async function defaultDownload(path: string): Promise<Buffer> {
  const { data, error } = await supabaseAdmin().storage.from(LAB_BUCKET).download(path);
  if (error || !data) throw new Error(`โหลดไฟล์ไม่สำเร็จ: ${error?.message ?? "ไม่พบไฟล์"}`);
  return Buffer.from(await data.arrayBuffer());
}

async function defaultVision(jpegBase64: string): Promise<VisionResult> {
  const model = await modelFor("draft");
  // พารามิเตอร์ตามชนิดโมเดล (โมเดล reasoning ไม่รับ temperature) · ถ้า OpenAI ไม่รับตัวใดให้ปรับแล้วลองใหม่ (เหมือนส่วนอื่นของแอป)
  let params = chatParams({ model, task: "draft", temperature: 0 });
  const messages = [
    { role: "system", content: VISION_SYSTEM },
    { role: "user", content: [{ type: "text", text: VISION_PROMPT }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpegBase64}`, detail: "high" } }] },
  ];
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      res = await openai().chat.completions.create({ ...params, messages, response_format: { type: "json_object" } } as any);
      break;
    } catch (e) {
      const bad = unsupportedParam(e);
      const next = bad && attempt < 4 ? adjustForUnsupported(params, bad.param, "draft") : null;
      if (!next) throw e;
      params = next;
    }
  }
  let json: unknown = null;
  try { json = parseJsonReply<unknown>(res.choices[0]?.message?.content ?? ""); } catch { /* ไม่ใช่ JSON */ }
  const input = res.usage?.prompt_tokens ?? 0, output = res.usage?.completion_tokens ?? 0;
  await recordLlmUsage(supabaseAdmin(), "chat", model, input, output).catch(() => undefined);
  return { json, model, input, output };
}

/** ภาพหน้าที่ปิดกรอบชื่อ/HN แล้ว · สัดส่วนหน้าไม่ตรงแบบฟอร์ม = null (ไม่ส่ง) */
export async function maskedPage(jpeg: Buffer): Promise<Buffer | null> {
  // 1) หมุนตาม EXIF + ย่อให้กว้างไม่เกิน 1500 ก่อน (สแกนความละเอียดสูงกว้าง 3309) 2) วัดขนาดจากภาพที่ย่อแล้ว แล้วค่อยวางแถบดำ
  // (ห้ามวางแถบดำและย่อใน sharp call เดียว: sharp ย่อภาพก่อนวาง แถบที่คำนวณจากขนาดเดิมจึงใหญ่เกินภาพ)
  const { data: base, info } = await sharp(jpeg).rotate().resize({ width: 1500, withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
  const rect = maskRect(info.width, info.height);
  if (!rect) return null;
  const width = Math.max(1, Math.min(rect.width, info.width - rect.left)), height = Math.max(1, Math.min(rect.height, info.height - rect.top));
  const black = await sharp({ create: { width, height, channels: 3, background: "#000000" } }).png().toBuffer();
  return sharp(base).composite([{ input: black, left: rect.left, top: rect.top }]).jpeg({ quality: 88 }).toBuffer();
}

interface ResultRow { id: string; patient_id: string | null; location_hn: string | null; hn_extraction_status: string | null; patient_name: string | null; pdf_path: string | null; pdf_version: number | null; version_number: number }

async function ourName(hn: string): Promise<string | null> {
  const { data } = await supabaseAdmin().from("patients").select("full_name").eq("hn", hn).maybeSingle();
  return (data as { full_name: string | null } | null)?.full_name ?? null;
}

/** อ่านค่าจาก PDF ของผลนี้ใหม่ทั้งฉบับ (แทนค่าเดิม รวมที่เจ้าหน้าที่เคยแก้) · ล้มเหลว = values_status failed */
export async function extractLabValues(resultId: string, deps: ExtractDeps = {}): Promise<{ status: "done" | "review" | "failed"; count: number; reason: string | null }> {
  const db = supabaseAdmin();
  const { data } = await db.from("lab_results").select("id, patient_id, location_hn, hn_extraction_status, patient_name, pdf_path, pdf_version, version_number").eq("id", resultId).maybeSingle();
  const r = data as ResultRow | null;
  if (!r) throw new LabValuesError("ไม่พบผลนี้", 404);
  if (!r.pdf_path) throw new LabValuesError("ยังไม่มีไฟล์ผลนี้", 404);
  const fail = async (message: string) => {
    await db.from("lab_results").update({ values_status: "failed", values_error: message.slice(0, 300), values_at: new Date().toISOString() }).eq("id", r.id);
    return { status: "failed" as const, count: 0, reason: message };
  };
  try {
    const pdf = await (deps.download ?? defaultDownload)(r.pdf_path);
    const jpegs = extractJpegs(pdf).slice(0, MAX_PAGES);
    if (!jpegs.length) return await fail("ไฟล์ไม่ใช่ภาพสแกนที่อ่านได้");
    const rows: LabValueRow[] = [];
    for (let i = 0; i < jpegs.length; i++) {
      const masked = await maskedPage(jpegs[i]);
      if (!masked) return await fail("รูปแบบหน้าไม่ตรงแบบฟอร์มที่รู้จัก (ไม่ส่งให้ AI)");
      const v = await (deps.vision ?? defaultVision)(masked.toString("base64"));
      if (!v.json) return await fail("โมเดลตอบไม่เป็น JSON");
      rows.push(...parseModelRows(v.json, i + 1).map((x) => ({ ...x, sort: rows.length + x.sort })));
    }
    if (!rows.length) return await fail("ไม่พบรายการผลในไฟล์");
    const verdict = autoApprove({ patientId: r.patient_id, locationHn: r.location_hn, hnStatus: r.hn_extraction_status, labName: r.patient_name, ourName: r.patient_id ? await ourName(r.patient_id) : null });
    await db.from("lab_result_values").delete().eq("result_id", r.id);
    const ins = await db.from("lab_result_values").insert(rows.map((x) => ({ ...x, result_id: r.id })));
    if (ins.error) return await fail(`บันทึกค่าไม่สำเร็จ: ${ins.error.message}`);
    const status = verdict.ok ? "done" : "review";
    await db.from("lab_results").update({ values_status: status, values_version: r.pdf_version ?? r.version_number, values_error: verdict.reason, values_at: new Date().toISOString() }).eq("id", r.id);
    await refreshDoctorHold(r.id);
    return { status, count: rows.length, reason: verdict.reason };
  } catch (e) {
    return await fail(errText(e));
  }
}

/** จับคู่คนไข้หลังอ่านค่าแล้ว (ผลเก่าที่ดึงรายคน): ตัดสินใหม่ว่าค่าขึ้นสมุดได้เลยหรือรอตรวจ · ไม่อ่านไฟล์ซ้ำ */
export async function recheckLabVerdict(resultId: string): Promise<"done" | "review" | "failed" | null> {
  const db = supabaseAdmin();
  const { data } = await db.from("lab_results").select("patient_id, location_hn, hn_extraction_status, patient_name, values_status").eq("id", resultId).maybeSingle();
  const r = data as (Pick<ResultRow, "patient_id" | "location_hn" | "hn_extraction_status" | "patient_name"> & { values_status: "done" | "review" | "failed" | null }) | null;
  if (!r || r.values_status == null || r.values_status === "failed") return r?.values_status ?? null;
  const verdict = autoApprove({ patientId: r.patient_id, locationHn: r.location_hn, hnStatus: r.hn_extraction_status, labName: r.patient_name, ourName: r.patient_id ? await ourName(r.patient_id) : null });
  const status = verdict.ok ? "done" : "review";
  await db.from("lab_results").update({ values_status: status, values_error: verdict.reason }).eq("id", resultId);
  return status;
}

/** เปิดอ่านค่าอัตโนมัติใน cron หรือยัง: settings key lab_values_auto = true · ปิดไว้เป็นค่าเริ่มต้นจนกว่าเจ้าของระบบยืนยันความแม่นยำ (อ่านเองรายผลจากหน้าเจ้าหน้าที่ได้เสมอ) */
export async function labValuesAutoOn(): Promise<boolean> {
  const { data } = await supabaseAdmin().from("settings").select("value").eq("key", "lab_values_auto").maybeSingle();
  const v = (data as { value?: unknown } | null)?.value;
  return v === true || v === "true";
}

/** HN ไหนมีสมุดสุขภาพ (ผูก LINE กับ HN แล้ว) · lab patient_id อาจมี/ไม่มีศูนย์นำหน้า */
async function hnsWithBook(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!ids.length) return out;
  const vars = [...new Set(ids.flatMap(hnVariants))];
  const { data } = await supabaseAdmin().from("patient_links").select("hn").in("hn", vars).limit(2000);
  const linked = new Set(((data ?? []) as { hn: string }[]).flatMap((l) => hnVariants(l.hn)));
  for (const id of ids) if (hnVariants(id).some((v) => linked.has(v))) out.add(id);
  return out;
}

/** ผลที่ยังไม่เคยอ่านค่า (หรือแล็บออกฉบับแก้) · ครั้งละไม่กี่ฉบับ ให้อยู่ในเวลาของ cron
 *  ประหยัดค่า AI: อ่านเฉพาะคนที่มีสมุดสุขภาพ (ผูก LINE แล้ว) · คนที่ผูกทีหลัง ผลล่าสุด 200 ฉบับจะถูกอ่านให้ในรอบถัดไป
 *  คนที่ไม่มีสมุด เจ้าหน้าที่กด "อ่านค่า" เองในหน้าผลแล็บได้ */
export async function processPendingLabValues(limit = 4, deps: ExtractDeps = {}): Promise<{ tried: number; done: number; review: number; failed: number }> {
  const out = { tried: 0, done: 0, review: 0, failed: 0 };
  const { data } = await supabaseAdmin().from("lab_results").select("id, patient_id, values_status, values_version, pdf_version, version_number")
    .not("pdf_path", "is", null).not("patient_id", "is", null).order("created_at", { ascending: false }).limit(200);
  const pending = ((data ?? []) as { id: string; patient_id: string; values_status: string | null; values_version: number | null; pdf_version: number | null; version_number: number }[])
    .filter((x) => x.values_status == null || (x.values_status !== "failed" && (x.values_version ?? 0) < (x.pdf_version ?? x.version_number)));
  const book = await hnsWithBook([...new Set(pending.map((x) => x.patient_id))]);
  const todo = pending.filter((x) => book.has(x.patient_id)).slice(0, limit);
  for (const t of todo) {
    out.tried++;
    const r = await extractLabValues(t.id, deps);
    out[r.status]++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// เจ้าหน้าที่: ดู/แก้ไข
// ---------------------------------------------------------------------------
export interface StaffLabValue {
  id: string; page: number; sort: number; section: string | null; name: string; specimen: string | null; method: string | null;
  value: string; flag: LabFlag | null; ref: string | null; unit: string | null; level: LabLevel; edited: boolean;
}
const VALUE_COLS = "id, page, sort, section, name, specimen, method, value_text, value_num, flag, ref_text, unit, edited_at";
type ValueDb = { id: string; page: number; sort: number; section: string | null; name: string; specimen: string | null; method: string | null; value_text: string; value_num: number | null; flag: LabFlag | null; ref_text: string | null; unit: string | null; edited_at: string | null };
const staffView = (v: ValueDb): StaffLabValue => ({ id: v.id, page: v.page, sort: v.sort, section: v.section, name: v.name, specimen: v.specimen, method: v.method, value: v.value_text, flag: v.flag, ref: v.ref_text, unit: v.unit, level: levelOf(v), edited: !!v.edited_at });

export async function staffLabValues(resultId: string) {
  if (!/^[\w-]{1,64}$/.test(resultId)) throw new LabValuesError("ไม่พบผลนี้", 404);
  const db = supabaseAdmin();
  const [{ data: r }, { data: vals }] = await Promise.all([
    db.from("lab_results").select("id, values_status, values_error, values_at, doctor_hold, doctor_released_at").eq("id", resultId).maybeSingle(),
    db.from("lab_result_values").select(VALUE_COLS).eq("result_id", resultId).order("page").order("sort"),
  ]);
  const head = r as { id: string; values_status: "done" | "review" | "failed" | null; values_error: string | null; values_at: string | null; doctor_hold?: boolean; doctor_released_at?: string | null } | null;
  if (!head) throw new LabValuesError("ไม่พบผลนี้", 404);
  return {
    id: head.id, status: head.values_status, error: head.values_error, at: head.values_at, values: ((vals ?? []) as ValueDb[]).map(staffView),
    // พบโรค: แพทย์ต้องแจ้งผลเอง · released = กด "แพทย์แจ้งผลแล้ว" ไปแล้ว
    hold: !!head.doctor_hold, released: head.doctor_released_at ?? null,
  };
}

async function touch(resultId: string) {
  await supabaseAdmin().from("lab_results").update({ values_at: new Date().toISOString() }).eq("id", resultId);
}

export interface ValueInput { name?: unknown; value?: unknown; flag?: unknown; ref?: unknown; unit?: unknown; section?: unknown }
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function patchOf(b: ValueInput, requireAll: boolean) {
  const p: Record<string, unknown> = {};
  if (b.name !== undefined || requireAll) { const n = text(b.name, 80); if (!n) throw new LabValuesError("ต้องมีชื่อรายการ"); p.name = n; }
  if (b.value !== undefined || requireAll) { const v = text(b.value, 60); if (!v) throw new LabValuesError("ต้องมีค่าผล"); p.value_text = v; p.value_num = parseNumber(v); }
  if (b.flag !== undefined) { const f = text(b.flag, 4).toUpperCase(); if (f && !normalizeFlag(f)) throw new LabValuesError("เครื่องหมายต้องเป็น H L HH LL R A หรือว่าง"); p.flag = f || null; }
  if (b.ref !== undefined) p.ref_text = text(b.ref, 40) || null;
  if (b.unit !== undefined) p.unit = text(b.unit, 24) || null;
  if (b.section !== undefined) p.section = text(b.section, 60) || null;
  return p;
}

export async function editLabValue(staffId: string, resultId: string, valueId: string, b: ValueInput) {
  if (!/^[\w-]{1,64}$/.test(valueId)) throw new LabValuesError("ไม่พบรายการ", 404);
  const p = patchOf(b, false);
  if (!Object.keys(p).length) throw new LabValuesError("ไม่มีอะไรให้แก้");
  const { data } = await supabaseAdmin().from("lab_result_values").update({ ...p, edited_by: staffId, edited_at: new Date().toISOString() }).eq("id", valueId).eq("result_id", resultId).select("id");
  if (!(data ?? []).length) throw new LabValuesError("ไม่พบรายการ", 404);
  await touch(resultId);
  await refreshDoctorHold(resultId);
  return staffLabValues(resultId);
}

export async function addLabValue(staffId: string, resultId: string, b: ValueInput) {
  const db = supabaseAdmin();
  const { data: last } = await db.from("lab_result_values").select("page, sort").eq("result_id", resultId).order("sort", { ascending: false }).limit(1);
  const l = ((last ?? []) as { page: number; sort: number }[])[0];
  const { error } = await db.from("lab_result_values").insert({ ...patchOf(b, true), result_id: resultId, page: l?.page ?? 1, sort: (l?.sort ?? -1) + 1, edited_by: staffId, edited_at: new Date().toISOString() });
  if (error) throw new LabValuesError("เพิ่มรายการไม่สำเร็จ", 500);
  await touch(resultId);
  await refreshDoctorHold(resultId);
  return staffLabValues(resultId);
}

export async function deleteLabValue(resultId: string, valueId: string) {
  if (!/^[\w-]{1,64}$/.test(valueId)) throw new LabValuesError("ไม่พบรายการ", 404);
  await supabaseAdmin().from("lab_result_values").delete().eq("id", valueId).eq("result_id", resultId);
  await touch(resultId);
  await refreshDoctorHold(resultId);
  return staffLabValues(resultId);
}

/** เจ้าหน้าที่ตรวจแล้ว ให้ขึ้นสมุดคนไข้ (ผลที่ HN/ชื่อไม่ตรง หรืออ่านไม่ได้แล้วกรอกเอง) */
export async function approveLabValues(resultId: string) {
  const db = supabaseAdmin();
  const { count } = await db.from("lab_result_values").select("id", { count: "exact", head: true }).eq("result_id", resultId);
  if (!count) throw new LabValuesError("ยังไม่มีค่าให้ขึ้นสมุด");
  await db.from("lab_results").update({ values_status: "done", values_error: null, values_at: new Date().toISOString() }).eq("id", resultId);
  await refreshDoctorHold(resultId);
  return staffLabValues(resultId);
}

/** ซ่อนค่าจากสมุดคนไข้ (ไม่ลบค่า) */
export async function hideLabValues(resultId: string) {
  await supabaseAdmin().from("lab_results").update({ values_status: "review", values_error: "เจ้าหน้าที่ซ่อนจากสมุดคนไข้", values_at: new Date().toISOString() }).eq("id", resultId);
  return staffLabValues(resultId);
}

// ---------------------------------------------------------------------------
// คนไข้ (LIFF)
// ---------------------------------------------------------------------------
export interface PatientLabValue { name: string; text: string; unit: string; ref: string; level: LabLevel; section: string; std: boolean; prev: { date: string; text: string }[]; canTrend: boolean }

/** ค่าของผลนี้ (เฉพาะที่ขึ้นสมุดแล้ว) + ค่าครั้งก่อนของตัวเลขที่ดูแนวโน้มได้ (ไม่รวมโรคติดเชื้อ) */
export async function patientLabValues(resultId: string, hn: string, orderDate: string | null) {
  const db = supabaseAdmin();
  const { data: head } = await db.from("lab_results").select("values_status").eq("id", resultId).maybeSingle();
  if ((head as { values_status: string | null } | null)?.values_status !== "done") return [] as PatientLabValue[];
  const { data } = await db.from("lab_result_values").select(VALUE_COLS).eq("result_id", resultId).order("page").order("sort");
  const rows = (data ?? []) as ValueDb[];
  const names = [...new Set(rows.filter((v) => trendable(v)).map((v) => v.name))];
  const prev = new Map<string, { date: string; text: string }[]>();
  if (names.length) {
    const { data: older } = await db.from("lab_results").select("id, order_datetime").eq("patient_id", hn).eq("values_status", "done").neq("id", resultId).order("order_datetime", { ascending: false }).limit(8);
    const olds = ((older ?? []) as { id: string; order_datetime: string | null }[]).filter((o) => o.order_datetime && (!orderDate || o.order_datetime.slice(0, 10) < orderDate));
    if (olds.length) {
      const { data: ov } = await db.from("lab_result_values").select("result_id, name, value_text, value_num").in("result_id", olds.map((o) => o.id)).in("name", names);
      const dateOf = new Map(olds.map((o) => [o.id, o.order_datetime!.slice(0, 10)]));
      for (const x of (ov ?? []) as { result_id: string; name: string; value_text: string; value_num: number | null }[]) {
        if (x.value_num == null) continue;
        const list = prev.get(x.name) ?? [];
        list.push({ date: dateOf.get(x.result_id)!, text: x.value_text });
        prev.set(x.name, list);
      }
      for (const list of prev.values()) list.sort((a, z) => z.date.localeCompare(a.date));
    }
  }
  return rows.map((v): PatientLabValue => {
    const p = (prev.get(v.name) ?? []).slice(0, 4);
    return { name: v.name, text: v.value_text, unit: v.unit ?? "", ref: v.ref_text ?? "", level: labLevel(v), section: v.section ?? "", std: isStdTest(v.name), prev: p, canTrend: trendable(v) && p.length > 0 };
  });
}

/** จำนวนค่าที่ต้องดู (รวมโรคติดเชื้อ/ภูมิ) + ระดับที่แย่ที่สุด ใช้สีของคำเตือน · ผลที่พักให้แพทย์แจ้ง = 0 */
export async function watchCount(resultId: string): Promise<{ n: number; worst: LabLevel }> {
  const none = { n: 0, worst: "ok" as LabLevel };
  const { data: head } = await supabaseAdmin().from("lab_results").select("values_status, doctor_hold, doctor_released_at").eq("id", resultId).maybeSingle();
  const h = head as { values_status: string | null; doctor_hold?: boolean; doctor_released_at?: string | null } | null;
  if (h?.values_status !== "done" || (h.doctor_hold && !h.doctor_released_at)) return none;
  const { data } = await supabaseAdmin().from("lab_result_values").select(VALUE_COLS).eq("result_id", resultId);
  const levels = ((data ?? []) as ValueDb[]).map(labLevel).filter((l) => l !== "ok");
  if (!levels.length) return none;
  return { n: levels.length, worst: levels.reduce((a, l) => (levelRank(l) > levelRank(a) ? l : a), levels[0]) };
}

/** ผลเบื้องต้นสำหรับการ์ด LINE: ค่าที่ผิดปกติ (แย่สุดก่อน) + จำนวนค่าปกติ · ไม่รวมผลตรวจโรคติดเชื้อ/ภูมิ ทุกกรณี
 *  ยังไม่มีค่า/ผลที่พักให้แพทย์แจ้ง = null */
export async function labPreview(resultId: string): Promise<{ watch: { name: string; text: string; unit: string; level: "high" | "veryHigh" | "low" | "abn" }[]; ok: number } | null> {
  const db = supabaseAdmin();
  const { data: head } = await db.from("lab_results").select("values_status, doctor_hold, doctor_released_at").eq("id", resultId).maybeSingle();
  const h = head as { values_status: string | null; doctor_hold?: boolean; doctor_released_at?: string | null } | null;
  if (h?.values_status !== "done" || (h.doctor_hold && !h.doctor_released_at)) return null;
  const { data } = await db.from("lab_result_values").select(VALUE_COLS).eq("result_id", resultId).order("page").order("sort");
  const rows = ((data ?? []) as ValueDb[]).filter((v) => !isStdTest(v.name) && !stdKind(v.name));
  if (!rows.length) return null;
  const graded = rows.map((v) => ({ v, level: labLevel(v) }));
  const watch = graded.filter((g) => g.level !== "ok")
    .sort((a, b) => levelRank(b.level) - levelRank(a.level))
    .map(({ v, level }) => ({ name: v.name, text: v.value_text, unit: v.unit ?? "", level: level as "high" | "veryHigh" | "low" | "abn" }));
  return { watch, ok: graded.length - watch.length };
}

export { sectionsOf };

/** พบโรคในค่าที่อ่านได้ (ทุกสถานะ แม้ยังรอตรวจ) → พักผลให้แพทย์แจ้ง · แก้ค่าแล้วไม่พบ = ปลดพัก */
export async function refreshDoctorHold(resultId: string): Promise<boolean> {
  const db = supabaseAdmin();
  const { data } = await db.from("lab_result_values").select(VALUE_COLS).eq("result_id", resultId);
  const hold = diseaseFound((data ?? []) as ValueDb[]);
  await db.from("lab_results").update({ doctor_hold: hold }).eq("id", resultId);
  return hold;
}

/** แพทย์แจ้งผลกับคนไข้แล้ว: เปิดผลและ PDF ในสมุด (ไม่ส่งข้อความซ้ำ) */
export async function releaseDoctorHold(resultId: string, staffId: string) {
  await supabaseAdmin().from("lab_results").update({ doctor_released_at: new Date().toISOString(), doctor_released_by: staffId }).eq("id", resultId);
  return staffLabValues(resultId);
}

// ---------------------------------------------------------------------------
// แนวโน้มค่าเดียวข้ามหลายครั้ง (กราฟ) · เฉพาะตัวเลข ไม่ใช่กลุ่มโรคติดเชื้อ ไม่เกิน 24 ครั้งล่าสุด
// ---------------------------------------------------------------------------
export interface TrendPoint { date: string; text: string; value: number; level: LabLevel }
const sameUnit = (a: string | null, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

async function doneResults(hn: string, limit: number): Promise<{ id: string; date: string }[]> {
  const { data } = await supabaseAdmin().from("lab_results").select("id, order_datetime, created_at").eq("patient_id", hn).eq("values_status", "done").order("order_datetime", { ascending: false }).limit(limit);
  return ((data ?? []) as { id: string; order_datetime: string | null; created_at: string }[]).map((r) => ({ id: r.id, date: (r.order_datetime ?? r.created_at).slice(0, 10) }));
}
type SeriesRow = { result_id: string; name: string; value_text: string; value_num: number | null; flag: LabFlag | null; ref_text: string | null; unit: string | null };

export async function labTrend(hn: string, rawName: unknown, rawUnit: unknown) {
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 80) : "";
  const unit = typeof rawUnit === "string" ? rawUnit.trim().slice(0, 24) : "";
  if (!name || isStdTest(name)) throw new LabValuesError("ไม่พบรายการนี้", 404);
  const results = await doneResults(hn, 24);
  if (!results.length) return { name, unit, ref: "", points: [] as TrendPoint[] };
  const { data } = await supabaseAdmin().from("lab_result_values").select("result_id, name, value_text, value_num, flag, ref_text, unit").in("result_id", results.map((r) => r.id)).eq("name", name);
  const dateOf = new Map(results.map((r) => [r.id, r.date]));
  const rows = ((data ?? []) as SeriesRow[]).filter((x) => x.value_num != null && sameUnit(x.unit, unit));
  const points = rows.map((x): TrendPoint => ({ date: dateOf.get(x.result_id)!, text: x.value_text, value: Number(x.value_num), level: levelOf({ value_text: x.value_text, value_num: x.value_num, flag: x.flag, ref_text: x.ref_text }) }))
    .sort((a, z) => a.date.localeCompare(z.date));
  const latest = [...rows].sort((a, z) => dateOf.get(z.result_id)!.localeCompare(dateOf.get(a.result_id)!))[0];
  return { name, unit, ref: latest?.ref_text ?? "", points };
}

/** การ์ดหน้าแรก: ค่าผิดปกติ (ตัวเลข ไม่ใช่โรคติดเชื้อ) ในผลล่าสุดที่มีผลอย่างน้อย 2 ครั้ง · ไม่เกิน 3 รายการ ไม่มี = ไม่แสดงการ์ด */
export async function homeTrends(hn: string): Promise<{ name: string; unit: string; text: string; level: LabLevel; series: number[] }[]> {
  const results = await doneResults(hn, 8);
  if (results.length < 2) return [];
  const db = supabaseAdmin();
  const { data: latest } = await db.from("lab_result_values").select("result_id, name, value_text, value_num, flag, ref_text, unit").eq("result_id", results[0].id).order("page").order("sort");
  const cand = ((latest ?? []) as SeriesRow[]).filter((v) => trendable(v) && levelOf({ value_text: v.value_text, value_num: v.value_num, flag: v.flag, ref_text: v.ref_text }) !== "ok");
  if (!cand.length) return [];
  const names = [...new Set(cand.map((v) => v.name))];
  const { data: all } = await db.from("lab_result_values").select("result_id, name, value_num, unit").in("result_id", results.map((r) => r.id)).in("name", names);
  const dateOf = new Map(results.map((r) => [r.id, r.date]));
  const out: { name: string; unit: string; text: string; level: LabLevel; series: number[] }[] = [];
  for (const v of cand) {
    const series = ((all ?? []) as { result_id: string; name: string; value_num: number | null; unit: string | null }[])
      .filter((x) => x.name === v.name && x.value_num != null && sameUnit(x.unit, v.unit ?? ""))
      .sort((a, z) => dateOf.get(a.result_id)!.localeCompare(dateOf.get(z.result_id)!)).map((x) => Number(x.value_num)).slice(-6);
    if (series.length < 2) continue;
    out.push({ name: v.name, unit: v.unit ?? "", text: v.value_text, level: levelOf({ value_text: v.value_text, value_num: v.value_num, flag: v.flag, ref_text: v.ref_text }), series });
    if (out.length >= 3) break;
  }
  return out;
}

/** ค่าผิดปกติของผลล่าสุดสำหรับแผงแชท (ไม่รวมโรคติดเชื้อ) · เฉพาะผลที่อ่านค่าเสร็จแล้ว · ไม่เกิน 8 รายการ */
export async function abnormalValues(resultId: string): Promise<{ name: string; text: string; unit: string; level: LabLevel }[]> {
  const db = supabaseAdmin();
  const { data: head } = await db.from("lab_results").select("values_status").eq("id", resultId).maybeSingle();
  if ((head as { values_status: string | null } | null)?.values_status !== "done") return [];
  const { data } = await db.from("lab_result_values").select(VALUE_COLS).eq("result_id", resultId).order("page").order("sort");
  return ((data ?? []) as ValueDb[])
    .map((v) => ({ name: v.name, text: v.value_text, unit: v.unit ?? "", level: labLevel(v) }))
    .filter((v) => v.level !== "ok").sort((a, z) => levelRank(z.level) - levelRank(a.level)).slice(0, 8);
}
