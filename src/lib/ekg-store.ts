// ผล EKG: แนบ → แพทย์อ่าน → เจ้าหน้าที่กดส่ง LINE → คนไข้เห็นในสมุด
// คนไข้เห็นเฉพาะแถวที่ sent_at มีค่าและยังไม่ถูกลบ · ไม่ใช้ AI อ่าน และไม่อยู่ในข้อความที่ AI เห็น
import crypto from "node:crypto";
import sharp from "sharp";
import { bangkokToday, pickLanguage } from "./appointment-rules";
import { loadAppointmentSettings } from "./appointment-store";
import { lineSendMessages } from "./channels/line";
import { EKG_MAX_IMAGES, EKG_NOTE_MAX, EKG_PAGE_SIZE, ekgFlex, ekgTimeline, jpegsToPdf, type EkgReading, type EkgRow } from "./ekg-rules";
import { detectDocType, MAX_FILE_BYTES } from "./files";
import { patientNames } from "./health-book-staff";
import { LabError, lineErrorText, lineTargetsOf } from "./lab-results-store";
import { detectImageType, MAX_IMAGE_BYTES } from "./media";
import { CHAT_BUCKET, downloadFile, removeFiles } from "./media-store";
import { DEFAULT_CLINIC_PROFILE, getSetting } from "./mode";
import { hnVariants, linksOfConversation, normalizeHn } from "./patient-link-store";
import { supabaseAdmin } from "./supabase/admin";

export const EKG_BUCKET = "ekg-results";
const SIGNED_SECONDS = 600;
const COLS = "id, hn, patient_name, exam_date, file_path, pages, reading, note, sent_at, send_error, first_viewed_at, view_count, created_at, updated_at";
interface Db { id: string; hn: string; patient_name: string | null; exam_date: string; file_path: string; pages: number | null; reading: EkgReading; note: string | null; sent_at: string | null; send_error: string | null; first_viewed_at: string | null; view_count: number | null; created_at: string; updated_at: string }
const db = () => supabaseAdmin();
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,64}$/.test(v);
const view = (r: Db): EkgRow => ({ id: r.id, hn: r.hn, name: r.patient_name, examDate: r.exam_date, pages: r.pages, reading: r.reading, note: r.note, sentAt: r.sent_at, sendError: r.send_error, viewedAt: r.first_viewed_at, createdAt: r.created_at });

async function load(id: unknown): Promise<Db> {
  const { data } = isId(id) ? await db().from("ekg_results").select(COLS).eq("id", id).is("deleted_at", null).maybeSingle() : { data: null };
  if (!data) throw new LabError("ไม่พบผล EKG นี้", 404);
  return data as unknown as Db;
}
async function log(ekgId: string, action: "add" | "edit" | "send" | "delete", staffId: string, detail: Record<string, unknown> | null = null) {
  const { error } = await db().from("ekg_events").insert({ ekg_id: ekgId, action, staff_id: staffId, detail });
  if (error) console.error("ekg log failed", error.message);
}
const saveError = (e: { message: string; code?: string }) => {
  console.error("ekg save failed", e.message);
  return new LabError(/ekg_results/.test(e.message) && /(exist|schema cache)/.test(e.message) ? "ยังไม่ได้รัน SQL 103_ekg_results.sql" : "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
};

function fields(b: Record<string, unknown>, now: number): { exam_date: string; reading: EkgReading; note: string | null } {
  const d = String(b.examDate ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`)) || d > bangkokToday(now)) throw new LabError("วันที่ตรวจไม่ถูกต้อง");
  if (b.reading !== "pending" && b.reading !== "normal" && b.reading !== "see_doctor") throw new LabError("เลือกผลอ่านของแพทย์");
  return { exam_date: d, reading: b.reading, note: String(b.note ?? "").trim().slice(0, EKG_NOTE_MAX) || null };
}

/** ไฟล์ที่อัปโหลดไว้ชั่วคราว → PDF ไฟล์เดียว: PDF 1 ไฟล์ หรือรูปไม่เกิน 10 รูป (ชนิดดูจากเนื้อไฟล์) */
async function toPdf(raws: Buffer[]): Promise<{ pdf: Buffer; pages: number | null }> {
  if (raws.some((r) => detectDocType(r) === "pdf")) {
    if (raws.length > 1) throw new LabError("แนบได้ PDF 1 ไฟล์ หรือรูปหลายรูป ไม่ปนกัน");
    if (raws[0].length > MAX_FILE_BYTES) throw new LabError("ไฟล์ PDF ใหญ่เกิน 25MB");
    return { pdf: raws[0], pages: null };
  }
  const imgs = [];
  for (const raw of raws) {
    const kind = detectImageType(raw);
    if (!kind) throw new LabError("รองรับเฉพาะรูป (JPG, PNG, HEIC) และ PDF");
    if (raw.length > MAX_IMAGE_BYTES) throw new LabError("รูปใหญ่เกิน 10MB");
    try {
      let src = raw;
      if (kind === "heic") { const { default: convert } = await import("heic-convert"); src = Buffer.from(await convert({ buffer: raw, format: "JPEG", quality: 0.92 })); }
      // เส้นกราฟบาง: เก็บละเอียดกว่ารูปแชท
      const out = await sharp(src, { limitInputPixels: 80_000_000 }).rotate().resize({ width: 2600, height: 2600, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).toColourspace("srgb").jpeg({ quality: 86 }).toBuffer({ resolveWithObject: true });
      imgs.push({ data: out.data, width: out.info.width, height: out.info.height, gray: out.info.channels === 1 });
    } catch (e) {
      console.error("ekg image failed", e instanceof Error ? e.message : e);
      throw new LabError("เปิดรูปไม่ได้ ถ่ายใหม่แล้วลองอีกครั้ง");
    }
  }
  return { pdf: jpegsToPdf(imgs), pages: imgs.length };
}

export async function ekgPatient(rawHn: unknown): Promise<{ hn: string; name: string | null }> {
  const hn = normalizeHn(String(rawHn ?? ""));
  if (!hn) throw new LabError("HN ต้องเป็นตัวเลขไม่เกิน 9 หลัก");
  return { hn, name: (await patientNames([hn])).get(hn) ?? null };
}

/** แนบผลใหม่ · ต้องยืนยันชื่อที่เห็นบนจอ (confirmName) ตรงกับชื่อของ HN นี้ กันแนบผิดคน */
export async function addEkg(staffId: string, b: Record<string, unknown>, now = Date.now()): Promise<EkgRow> {
  const paths = Array.isArray(b.files) ? b.files.filter((p): p is string => typeof p === "string" && /^uploads\/staff-[\w-]{36}$/.test(p)) : [];
  try {
    if (!paths.length) throw new LabError("ยังไม่ได้เลือกไฟล์");
    if (paths.length > EKG_MAX_IMAGES) throw new LabError(`แนบได้ไม่เกิน ${EKG_MAX_IMAGES} รูป`);
    const f = fields(b, now);
    const { hn, name } = await ekgPatient(b.hn);
    if (!name) throw new LabError("ไม่พบ HN นี้ในระบบ", 404);
    if (b.confirmName !== name) throw new LabError("ยืนยันชื่อคนไข้ก่อนบันทึก", 409);
    const raws: Buffer[] = [];
    for (const p of paths) raws.push(await downloadFile(CHAT_BUCKET, p).catch(() => { throw new LabError("อัปโหลดไม่สำเร็จ เลือกไฟล์ใหม่อีกครั้ง"); }));
    const { pdf, pages } = await toPdf(raws);
    const id = crypto.randomUUID(), path = `${hn}/${id}.pdf`;
    const up = await db().storage.from(EKG_BUCKET).upload(path, pdf, { contentType: "application/pdf" });
    if (up.error) { console.error("ekg upload failed", up.error.message); throw new LabError(/bucket/i.test(up.error.message) ? "ยังไม่ได้รัน SQL 103_ekg_results.sql" : "เก็บไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง", 500); }
    const at = new Date(now).toISOString();
    const { data, error } = await db().from("ekg_results").insert({ id, hn, patient_name: name, file_path: path, pages, ...f, created_by: staffId, view_count: 0, created_at: at, updated_at: at, ...(f.reading === "pending" ? {} : { read_by: staffId, read_at: at }) }).select(COLS).single();
    if (error) { await removeFiles(EKG_BUCKET, [path]); throw saveError(error); }
    await log(id, "add", staffId, { reading: f.reading, exam_date: f.exam_date });
    return view(data as unknown as Db);
  } finally {
    if (paths.length) await removeFiles(CHAT_BUCKET, paths).catch(() => undefined);
  }
}

/** แก้วันที่ ผลอ่าน หมายเหตุ · ผลที่ส่งแล้วกลับเป็น "ยังไม่ส่ง" คนไข้ไม่เห็นจนกดส่งใหม่ */
export async function editEkg(staffId: string, id: unknown, b: Record<string, unknown>, now = Date.now()): Promise<EkgRow> {
  const r = await load(id);
  const f = fields(b, now);
  if (f.exam_date === r.exam_date && f.reading === r.reading && f.note === r.note) return view(r);
  const at = new Date(now).toISOString();
  const read = f.reading === r.reading ? {} : f.reading === "pending" ? { read_by: null, read_at: null } : { read_by: staffId, read_at: at };
  const { data, error } = await db().from("ekg_results").update({ ...f, ...read, sent_at: null, sent_by: null, send_error: null, first_viewed_at: null, view_count: 0, updated_at: at }).eq("id", r.id).is("deleted_at", null).select(COLS).single();
  if (error) throw saveError(error);
  await log(r.id, "edit", staffId, { from: { exam_date: r.exam_date, reading: r.reading, note: r.note, sent_at: r.sent_at }, to: f });
  return view(data as unknown as Db);
}

export async function deleteEkg(staffId: string, id: unknown, now = Date.now()) {
  const r = await load(id);
  const { error } = await db().from("ekg_results").update({ deleted_at: new Date(now).toISOString(), deleted_by: staffId }).eq("id", r.id);
  if (error) throw saveError(error);
  await log(r.id, "delete", staffId, { hn: r.hn, reading: r.reading, sent_at: r.sent_at });
  return { deleted: true };
}

/** เจ้าหน้าที่กดส่ง: แพทย์ต้องอ่านแล้ว · ส่งทุกบัญชี LINE ที่ผูก HN นี้ */
export async function sendEkg(staffId: string, id: unknown, now = Date.now()): Promise<{ row: EkgRow; accounts: number }> {
  const r = await load(id);
  if (r.reading === "pending") throw new LabError("แพทย์ยังไม่ได้อ่านผล ส่งไม่ได้", 409);
  const liff = process.env.NEXT_PUBLIC_LINE_HEALTH_LIFF_ID?.trim();
  if (!liff) throw new LabError("ยังไม่ได้ตั้งค่าสมุดสุขภาพใน LINE", 409);
  const { targets, blocked } = await lineTargetsOf(r.hn);
  if (!targets.length) throw new LabError(blocked[0] ?? "คนไข้ยังไม่ได้ผูก LINE", 409);
  const at = new Date(now).toISOString();
  const before = r.sent_at;
  // เปิดให้คนไข้เห็นก่อนส่งการ์ด: กดปุ่มทันทีก็เปิดได้ · มีคนแก้ผลระหว่างนี้ = ไม่ส่ง
  const { data: claimed, error } = await db().from("ekg_results").update({ sent_at: at, sent_by: staffId, send_error: null, updated_at: at }).eq("id", r.id).eq("updated_at", r.updated_at).is("deleted_at", null).select(COLS);
  if (error) throw saveError(error);
  if (!(claimed ?? []).length) throw new LabError("ผลนี้เพิ่งถูกแก้ ปิดแล้วเปิดใหม่อีกครั้ง", 409);
  const [profile, settings] = await Promise.all([getSetting<{ name?: string }>("clinic_profile", DEFAULT_CLINIC_PROFILE), loadAppointmentSettings()]);
  const clinic = profile?.name?.trim() || DEFAULT_CLINIC_PROFILE.name;
  let accounts = 0, last = blocked[0] ?? "";
  for (const t of targets) {
    const lang = pickLanguage(t.language) === "th" ? "th" as const : "en" as const;
    const showName = (await linksOfConversation(t.conversationId)).length > 1;
    try {
      await lineSendMessages(t.userId, [ekgFlex({ lang, reading: r.reading, examDate: r.exam_date, patientName: r.patient_name, showName, clinic: lang === "en" ? settings.clinic_name_en.trim() || clinic : clinic, viewUrl: `https://liff.line.me/${liff}?ekg=${encodeURIComponent(r.id)}` })], undefined, { kind: "lab", conversationId: t.conversationId });
      accounts++;
      await db().from("messages").insert({ conversation_id: t.conversationId, direction: "out", sender_type: "system", body: ekgTimeline(view(r)), language: "th", external_id: null, imported_sender_name: "ผล EKG" });
    } catch (e) { last = lineErrorText(e); console.error("ekg send failed", last); }
  }
  if (!accounts) {
    // ส่งไม่ถึงใครเลย: คืนสถานะเดิม (เคยส่งแล้ว = ยังเห็นอยู่)
    await db().from("ekg_results").update({ sent_at: before, send_error: last || "ส่งไม่สำเร็จ" }).eq("id", r.id).eq("updated_at", at);
    throw new LabError(`ส่งไม่สำเร็จ${last ? `: ${last}` : ""}`, 502);
  }
  await log(r.id, "send", staffId, { accounts, reading: r.reading });
  return { row: view((claimed as unknown as Db[])[0]), accounts };
}

// ---------------------------------------------------------------------------
// เจ้าหน้าที่ดู
// ---------------------------------------------------------------------------
/** ยังไม่ได้รัน migration = รายการว่าง ไม่ทำให้หน้าอื่นพัง */
export async function ekgOfHns(hns: string[], limit = 20): Promise<EkgRow[]> {
  const list = [...new Set(hns.map((h) => normalizeHn(h)).filter((h): h is string => !!h))];
  if (!list.length) return [];
  const { data } = await db().from("ekg_results").select(COLS).in("hn", list).is("deleted_at", null).order("exam_date", { ascending: false }).order("created_at", { ascending: false }).limit(limit);
  return ((data ?? []) as unknown as Db[]).map(view);
}
export const ekgOfConversation = async (id: string) => ekgOfHns((await linksOfConversation(id)).map((l) => l.hn), 5);

export async function listEkg(o: { q?: string; page?: number; size?: number }): Promise<{ rows: EkgRow[]; total: number; page: number; waitRead: number; waitSend: number }> {
  const q = (o.q ?? "").replace(/[%_,()\\"'*]/g, " ").trim().slice(0, 60);
  const page = Math.max(1, Math.floor(Number(o.page) || 1));
  const size = Math.min(40, Math.max(5, Math.floor(Number(o.size) || EKG_PAGE_SIZE)));
  const count = (f: "read" | "send") => { const x = db().from("ekg_results").select("id", { count: "exact", head: true }).is("deleted_at", null); return f === "read" ? x.eq("reading", "pending") : x.neq("reading", "pending").is("sent_at", null); };
  let qy = db().from("ekg_results").select(COLS, { count: "exact" }).is("deleted_at", null);
  if (q) { const hn = normalizeHn(q); qy = qy.or(`patient_name.ilike.%${q}%${hn ? `,hn.eq.${hn}` : ""}`); }
  const [{ data, count: total }, a, b] = await Promise.all([
    qy.order("exam_date", { ascending: false }).order("created_at", { ascending: false }).range((page - 1) * size, page * size - 1), count("read"), count("send"),
  ]);
  return { rows: ((data ?? []) as unknown as Db[]).map(view), total: total ?? 0, page, waitRead: a.count ?? 0, waitSend: b.count ?? 0 };
}

async function signed(path: string): Promise<string> {
  const { data, error } = await db().storage.from(EKG_BUCKET).createSignedUrls([path], SIGNED_SECONDS);
  const url = (data ?? [])[0]?.signedUrl;
  if (error || !url) throw new LabError("เปิดไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง", 502);
  return url;
}
export const staffEkgUrl = async (id: unknown) => signed((await load(id)).file_path);

// ---------------------------------------------------------------------------
// คนไข้ (เรียกจาก health-book-store หลังตรวจว่าเป็นคนในบัญชีแล้ว) · เฉพาะที่ส่งแล้ว
// ---------------------------------------------------------------------------
async function sentRow(id: unknown): Promise<Db | null> {
  const { data } = isId(id) ? await db().from("ekg_results").select(COLS).eq("id", id).is("deleted_at", null).not("sent_at", "is", null).maybeSingle() : { data: null };
  const r = data as unknown as Db | null;
  return r && r.sent_at && r.reading !== "pending" ? r : null;
}
export const sentEkgHn = async (id: unknown) => (await sentRow(id))?.hn ?? null;
export async function patientEkg(hn: string, id: unknown): Promise<{ id: string; date: string; reading: "normal" | "see_doctor"; note: string | null } | null> {
  const r = await sentRow(id);
  if (!r || r.hn !== hn) return null;
  const at = new Date().toISOString();
  await db().from("ekg_results").update({ first_viewed_at: r.first_viewed_at ?? at, view_count: (r.view_count ?? 0) + 1 }).eq("id", r.id);
  return { id: r.id, date: r.exam_date, reading: r.reading as "normal" | "see_doctor", note: r.note };
}
export async function patientEkgUrl(hn: string, id: unknown): Promise<string | null> {
  const r = await sentRow(id);
  return r && r.hn === hn ? signed(r.file_path) : null;
}
export async function patientEkgList(hn: string, o: { before?: string | null; from?: string; to?: string; limit: number }): Promise<{ id: string; date: string; reading: EkgReading }[]> {
  let q = db().from("ekg_results").select("id, exam_date, reading").in("hn", hnVariants(hn)).is("deleted_at", null).not("sent_at", "is", null);
  if (o.before) q = q.lt("exam_date", o.before);
  if (o.from) q = q.gte("exam_date", o.from);
  if (o.to) q = q.lt("exam_date", o.to);
  const { data } = await q.order("exam_date", { ascending: false }).limit(o.limit);
  return ((data ?? []) as { id: string; exam_date: string; reading: EkgReading }[]).map((r) => ({ id: r.id, date: r.exam_date, reading: r.reading }));
}
