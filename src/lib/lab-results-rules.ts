// ผลแล็บจากแล็บนอก: ฟังก์ชันล้วน ไม่แตะฐานข้อมูล ใช้ได้ทั้ง server และหน้าเว็บ
import { localDate, OPEN_STATUSES, phrase, postbackData, thaiFullDate, type AppointmentStatus, type LanguagePack, type PhraseKey } from "./appointment-rules";
import { dmy } from "./date-format";
import { clock, timeRange } from "./time-format";

export const LAB_BUCKET = "lab-results";
/** ป้ายในไทม์ไลน์แชท (แสดงเป็น "⚙️ ส่งอัตโนมัติ · ผลแล็บ · …") */
export const LAB_SENDER_NAME = "ส่งอัตโนมัติ · ผลแล็บ";
/** คนไข้เปิดดู PDF ผ่าน signed URL อายุไม่เกิน 10 นาที */
export const LAB_SIGNED_URL_SECONDS = 600;
/** ห้ามเรียกระบบแล็บถี่กว่า 15 นาที (cron จริงทุก 30 นาที 13:00–18:00 น.) กันคนกดเรียก route ซ้ำ */
export const LAB_SYNC_MIN_INTERVAL_MS = 14 * 60_000;
/** ดูย้อนหลังกี่วันในแต่ละรอบ (หาผลใหม่ + version ที่แล็บแก้) */
export const LAB_SYNC_LOOKBACK_DAYS = 45;
export const LAB_SYNC_MAX_PAGES = 5;
/** ผลที่สั่งตรวจนานกว่านี้ ไม่แจ้งคนไข้อัตโนมัติ (กดส่งเองได้) */
export const LAB_AUTO_NOTIFY_MAX_AGE_DAYS = 30;
/** เวลาจากระบบแล็บไม่มีโซนเวลา (เช่น "2026-11-17T14:50:00") = เวลาไทย → ต่อท้าย +07:00 ก่อนเก็บลง timestamptz */
export function bmlTime(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  const iso = t.replace(" ", "T");
  return /(Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}+07:00`;
}

/** คนไข้รายแรกของระบบ: LN 26129150 (HN 4807, สั่งตรวจ 17 พ.ย. 69) — ผลที่ LN น้อยกว่านี้ไม่นำเข้าระบบเลย ตั้งแต่ LN นี้ขึ้นไปนำเข้าและแจ้งตามปกติ */
export const LAB_NOTIFY_FROM_LN = 26129150;
/** LN เป็นตัวเลขและน้อยกว่าจุดเริ่ม = ผลก่อนเริ่มระบบ (ไม่นำเข้า) · ไม่มี LN/อ่านไม่ได้ = นำเข้าตามปกติ (ไม่ทิ้งผลใหม่) */
export function labBeforeStart(ln: string | null | undefined): boolean {
  const digits = String(ln ?? "").replace(/\D/g, "");
  return !!digits && Number(digits) < LAB_NOTIFY_FROM_LN;
}
export const LAB_SYNC_STATE_KEY = "lab_sync_state";
export const LAB_TEAM_GROUP_KEY = "lab_team_line_group";

export type LabMatchStatus = "matched" | "unmatched" | "manual";
export type LabNotifyStatus = "pending" | "sent" | "unreachable" | "failed" | "skipped";

export interface LabResult {
  id: string;
  bml_id: string;
  ln: string | null;
  location_hn: string | null;
  hn_extraction_status: string | null;
  patient_id: string | null;
  patient_name: string | null;
  order_datetime: string | null;
  status: string | null;
  version_number: number;
  pdf_path: string | null;
  pdf_version: number | null;
  pdf_error: string | null;
  match_status: LabMatchStatus;
  notify_status: LabNotifyStatus;
  notified_at: string | null;
  notified_version: number | null;
  notify_error: string | null;
  team_notified_version: number | null;
  first_viewed_at: string | null;
  view_count: number;
  /** คนไข้เปิดดูในสมุดสุขภาพล่าสุด */
  viewed_in_book_at?: string | null;
  created_at: string;
  /** พบโรค: แพทย์ต้องแจ้งผลเอง (ไม่ส่งปุ่มดูผล ไม่เปิด PDF ให้คนไข้) */
  doctor_hold?: boolean;
  doctor_released_at?: string | null;
  values_status?: string | null;
  values_version?: number | null;
}
/** ผลที่ยังพักไว้ให้แพทย์แจ้ง */
export const heldForDoctor = (r: Pick<LabResult, "doctor_hold" | "doctor_released_at">) => !!r.doctor_hold && !r.doctor_released_at;

export const LAB_COLUMNS = "id, bml_id, ln, location_hn, hn_extraction_status, patient_id, patient_name, order_datetime, status, version_number, pdf_path, pdf_version, pdf_error, match_status, notify_status, notified_at, notified_version, notify_error, team_notified_version, first_viewed_at, view_count, viewed_in_book_at, created_at, doctor_hold, doctor_released_at, values_status, values_version";

export interface LabSyncState { last_run_at?: string | null; last_ok_at?: string | null; last_error?: string | null; initialized?: boolean }

/** ถึงเวลาเรียกระบบแล็บแล้วหรือยัง */
export function syncDue(state: LabSyncState | null | undefined, now = Date.now()): boolean {
  const last = Date.parse(state?.last_run_at ?? "");
  return !Number.isFinite(last) || now - last >= LAB_SYNC_MIN_INTERVAL_MS || last > now;
}

/** HN 9 หลักจาก location_hn (เฉพาะที่แล็บอ่านได้ ok) — อ่านไม่ได้/ว่าง/ไม่ใช่ตัวเลข = null ให้เจ้าหน้าที่จับคู่เอง */
export function labHn(locationHn: string | null | undefined, extraction: string | null | undefined): string | null {
  if (!/^(ok|success|succeeded|extracted|done)$/i.test((extraction ?? "").trim())) return null;
  const t = (locationHn ?? "").trim().replace(/^HN[\s:.-]*/i, "");
  return /^\d{1,9}$/.test(t) ? t.padStart(9, "0") : null;
}

/** ผลยังไม่สุดท้าย (รอผล/ยกเลิก) ไม่แจ้งคนไข้ */
export const isFinalLab = (status: string | null | undefined) => !/pend|process|wait|cancel|reject|draft/i.test(status ?? "");

export type SyncAction = "new" | "updated" | "same";
export function syncAction(existing: { version_number: number; pdf_path: string | null; pdf_version?: number | null } | null, version: number): SyncAction {
  if (!existing) return "new";
  if (version > existing.version_number) return "updated";
  // ไฟล์รอบก่อนโหลดไม่สำเร็จ: ลองโหลดใหม่ (ไม่นับเป็นการแก้ผล)
  return existing.pdf_path && (existing.pdf_version ?? existing.version_number) >= version ? "same" : "updated";
}

export const versionOf = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 1);

/** ควรแจ้งคนไข้อัตโนมัติไหม (หลังโหลด PDF และจับคู่แล้ว) */
export function shouldAutoNotify(r: Pick<LabResult, "patient_id" | "pdf_path" | "status" | "order_datetime" | "notified_version" | "version_number" | "notify_status">, now = Date.now()): boolean {
  // ไม่ได้ผูก LINE ตอนผลออก: ไม่แจ้งอัตโนมัติอีก (ผูกทีหลังก็ไม่ส่งเอง) ให้เจ้าหน้าที่กด "ส่งแจ้งคนไข้" เอง
  if (!r.patient_id || !r.pdf_path || !isFinalLab(r.status) || r.notify_status === "skipped" || r.notify_status === "unreachable") return false;
  if ((r.notified_version ?? 0) >= r.version_number) return false;
  const ordered = Date.parse(r.order_datetime ?? "");
  return !Number.isFinite(ordered) || now - ordered <= LAB_AUTO_NOTIFY_MAX_AGE_DAYS * 86_400_000;
}

/** รอบนี้แจ้งว่า "ผลมีการปรับปรุง" (เคยแจ้ง version ก่อนหน้าไปแล้ว) */
export const isUpdateNotice = (r: Pick<LabResult, "notified_version" | "version_number">) => (r.notified_version ?? 0) > 0 && (r.notified_version ?? 0) < r.version_number;

// ---------------------------------------------------------------------------
// นัดฟังผล
// ---------------------------------------------------------------------------
export interface LabAppointment {
  id: string; appoint_date: string; time_mode: string; time_start: string; time_end: string | null;
  status: AppointmentStatus; purpose_text: string | null; telemed_id?: string | null;
}
const HEARING = /ฟังผล|ผลแล็บ|ผลแลป|ผลเลือด|ผลตรวจ|lab\s*result|result/i;

/** นัดฟังผลที่ใกล้ที่สุดตั้งแต่วันนี้ (ยังไม่ปิด) */
export function resultHearingAppointment(appts: LabAppointment[], today: string): LabAppointment | null {
  return appts
    .filter((a) => OPEN_STATUSES.includes(a.status) && a.appoint_date >= today && HEARING.test(a.purpose_text ?? ""))
    .sort((a, b) => a.appoint_date.localeCompare(b.appoint_date) || a.time_start.localeCompare(b.time_start))[0] ?? null;
}

export const apptWhen = (a: Pick<LabAppointment, "appoint_date" | "time_mode" | "time_start" | "time_end">) =>
  `${thaiFullDate(a.appoint_date)} ${a.time_mode !== "exact" && a.time_end ? timeRange(a.time_start, a.time_end) : clock(a.time_start)} น.`;

/** หน้าเจ้าหน้าที่: 05/01/70 08:00–12:00 */
export const apptShort = (a: Pick<LabAppointment, "appoint_date" | "time_mode" | "time_start" | "time_end">) =>
  `${dmy(a.appoint_date)} ${a.time_mode !== "exact" && a.time_end ? timeRange(a.time_start, a.time_end) : clock(a.time_start)}`;

/** วันเวลานัดฟังผลตามภาษาของลูกค้า: ไม่มี pack = ไทย (apptWhen เดิม) · มี pack = วันที่ตาม locale ของ pack (ไม่มี locale = อังกฤษ) */
export const apptWhenFor = (a: Pick<LabAppointment, "appoint_date" | "time_mode" | "time_start" | "time_end">, pack?: Pick<LanguagePack, "locale"> | null) =>
  pack
    ? `${localDate(a.appoint_date, pack)}, ${a.time_mode !== "exact" && a.time_end ? timeRange(a.time_start, a.time_end) : clock(a.time_start)}`
    : apptWhen(a);

// ---------------------------------------------------------------------------
// ข้อความ (ไม่มีค่าผลตรวจ มีแค่แจ้งว่าออกแล้ว + ปุ่มเปิดดู)
// ---------------------------------------------------------------------------
export function labViewUrl(liffId: string | null | undefined, appUrl: string, labId: string): string {
  return liffId ? `https://liff.line.me/${liffId}?id=${encodeURIComponent(labId)}` : `${appUrl.replace(/\/$/, "")}/lab-result?id=${encodeURIComponent(labId)}`;
}
/** หน้าเลือกวันนัดฟังผล (LIFF เดียวกัน ?book=<lab_id>) */
export function labBookUrl(liffId: string | null | undefined, appUrl: string, labId: string): string {
  return liffId ? `https://liff.line.me/${liffId}?book=${encodeURIComponent(labId)}` : `${appUrl.replace(/\/$/, "")}/lab-result?book=${encodeURIComponent(labId)}`;
}
/** ชื่อบริการของคำขอนัดฟังผลที่คนไข้กดเลือกเอง (ใช้ flow "นัดที่ AI รับไว้" เดิม ให้เจ้าหน้าที่กดลงนัด) */
export const HEARING_SERVICE = "ฟังผลแล็บ";
/** คำขอนัดฟังผลที่ยังรอเจ้าหน้าที่ลงนัด */
export interface HearingRequest { id: string; conversation_id: string; date: string; time: string }

/** หน้า "ผลแล็บของฉัน" (LIFF เดียวกัน ไม่มี id = แสดงรายการ) */
export function labMineUrl(liffId: string | null | undefined, appUrl: string): string {
  return liffId ? `https://liff.line.me/${liffId}?mine=1` : `${appUrl.replace(/\/$/, "")}/lab-result?mine=1`;
}

/** คนไข้พิมพ์ขอ/ถามผลแล็บในแชท (ไม่รวมถามราคาตรวจ) */
const LAB_REQUEST = [
  /(?:ขอ|ดู|เช็ค|เช็ก|ส่ง|รับ|อยากได้|อยากดู|อยากทราบ|ทราบ|ถาม)\s*(?:ใบ)?ผล\s*(?:แล็บ|แลบ|แล็ป|แลป|lab|เลือด|ตรวจ)/i,
  /ผล\s*(?:แล็บ|แลบ|แล็ป|แลป|lab|เลือด|ตรวจ).{0,20}(?:ออก|หรือยัง|รึยัง|ยัง|ได้|ไหม|มั้ย|ยังไง|อย่างไร|ที่ไหน|เมื่อไหร่|เมื่อไร|\?)/i,
  /\b(?:lab|test|blood)\s*results?\b/i,
];
export const isLabResultRequest = (text: string | null | undefined) => {
  const t = (text ?? "").trim();
  return !!t && t.length <= 300 && !/ราคา|กี่บาท|เท่าไหร่|เท่าไร|price|cost/i.test(t) && LAB_REQUEST.some((re) => re.test(t));
};
export const LAB_LINK_REPLY_TEXT = "ดูผลแล็บของคุณได้ที่ปุ่ม \"ผลแล็บของฉัน\" (เปิดได้เฉพาะบัญชี LINE ที่ผูกกับคลินิก) มีข้อสงสัยเกี่ยวกับผล สอบถามเจ้าหน้าที่ได้เลยค่ะ";

/** ปุ่มลิงก์ไปหน้า "ผลแล็บของฉัน" อย่างเดียว (AI ไม่อ่าน/ไม่สรุปผล) */
export function labLinkFlex(url: string) {
  return {
    type: "flex",
    altText: "ดูผลแล็บของฉัน",
    contents: {
      type: "bubble", size: "kilo",
      body: { type: "box", layout: "vertical", contents: [{ type: "text", text: LAB_LINK_REPLY_TEXT, size: "sm", wrap: true }] },
      footer: { type: "box", layout: "vertical", contents: [{ type: "button", style: "primary", color: "#0f7a5f", height: "sm", action: { type: "uri", label: "ผลแล็บของฉัน", uri: url } }] },
    },
  };
}

export interface PatientNotice {
  clinic: string;
  patientName: string | null;
  /** บัญชีนี้ผูกหลาย HN: ระบุชื่อคนไข้ */
  showName: boolean;
  updated: boolean;
  orderDate: string | null;
  viewUrl: string;
  mineUrl: string;
  /** ลิงก์หน้าผลแล็บในสมุดสุขภาพ (ตั้ง LIFF สมุดไว้) · ไม่มี = ใช้ลิงก์ผลแล็บทั้งหมดแบบเดิม */
  bookLabsUrl?: string | null;
  /** ผลเบื้องต้น (ค่าที่อ่านได้ ไม่รวมโรคติดเชื้อ) · ไม่มี = ยังไม่มีค่า/ผลที่พักไว้ */
  summary?: LabPreview | null;
  /** หน้าเลือกวันนัดฟังผล (แสดงเมื่อยังไม่มีนัด) */
  bookUrl: string;
  appointment: LabAppointment | null;
  /** พบโรค: หัวข้อ "ผลตรวจออกแล้ว กรุณามาพบแพทย์" ไม่มีปุ่มดูผล */
  held?: boolean;
  /** คำแนะนำ 1 บรรทัด (เช่น ควรฉีดวัคซีน) ตามภาษาของบัญชี */
  advice?: string | null;
  /** ภาษาของบัญชี LINE นี้ (ไม่ใช่ไทย) · ไม่มี = ฉบับไทยเดิม · มี pack ต้องใช้ชื่อคลินิกภาษาอังกฤษใน clinic */
  pack?: LanguagePack | null;
}

export interface LabPreview { watch: { name: string; text: string; unit: string; level: "high" | "veryHigh" | "low" | "abn" }[]; ok: number }
/** แสดงค่าผิดปกติได้มากสุดกี่บรรทัดในการ์ด */
export const SUMMARY_ROWS = 4;
const LV_TH = { high: "สูง", veryHigh: "สูงมาก", low: "ต่ำ", abn: "ผิดปกติ" } as const;
const LV_KEY = { high: "lab.lvHigh", veryHigh: "lab.lvVeryHigh", low: "lab.lvLow", abn: "lab.lvAbn" } as const;
const lvText = (n: PatientNotice, l: LabPreview["watch"][number]["level"]) => tr(n, LV_TH[l], LV_KEY[l]);
const valText = (w: LabPreview["watch"][number]) => [w.text, w.unit].filter(Boolean).join(" ");
/** บรรทัดผลเบื้องต้น (ใช้ทั้งการ์ดและข้อความ) */
export function summaryLines(n: PatientNotice): { title: string; rows: { name: string; value: string; level: string; worse: boolean }[]; tail: string[] } | null {
  const s = n.summary;
  if (!s || n.held || (!s.watch.length && !s.ok)) return null;
  if (!s.watch.length) return { title: tr(n, `✓ ทุกค่าอยู่ในเกณฑ์ปกติ (${s.ok} รายการ)`, "lab.sumAllOk").replace("{n}", String(s.ok)), rows: [], tail: [] };
  const shown = s.watch.slice(0, SUMMARY_ROWS);
  const more = s.watch.length - shown.length;
  return {
    title: n.pack ? phrase(n.pack, "lab.sumWatch", { n: s.watch.length }) : `ค่าที่ควรดูแล ${s.watch.length} รายการ`,
    rows: shown.map((w) => ({ name: w.name, value: valText(w), level: lvText(n, w.level), worse: w.level === "veryHigh" })),
    tail: [
      ...(more > 0 ? [n.pack ? phrase(n.pack, "lab.sumMore", { n: more }) : `และอีก ${more} รายการ`] : []),
      ...(s.ok ? [n.pack ? phrase(n.pack, "lab.sumRest", { n: s.ok }) : `ค่าอื่นอยู่ในเกณฑ์ปกติ (${s.ok} รายการ)`] : []),
    ],
  };
}

/** ข้อความในการ์ด: ไทยตามเดิม หรือวลีจาก pack (อังกฤษ/ภาษาที่แปลแล้ว) */
const tr = (n: PatientNotice, th: string, key: PhraseKey) => (n.pack ? phrase(n.pack, key) : th);
/** ชื่อปุ่ม LINE ยาวได้ไม่เกิน 20 ตัวอักษร (คำแปลอาจยาวกว่าต้นฉบับ) */
const btn = (label: string) => [...label].slice(0, 20).join("");
const noticeWhen = (n: PatientNotice, a: LabAppointment) => apptWhenFor(a, n.pack);
const noticeHead = (n: PatientNotice) => n.held ? tr(n, "ผลตรวจออกแล้ว กรุณามาพบแพทย์", "lab.held") : (n.updated ? tr(n, "ผลแล็บของคุณมีการปรับปรุง", "lab.updated") : tr(n, "ผลแล็บของคุณออกแล้ว", "lab.ready"));

export function patientNoticeText(n: PatientNotice): string {
  const head = noticeHead(n);
  return [
    `${head}${n.showName && n.patientName ? ` (${n.patientName})` : ""}`,
    n.held ? tr(n, "แพทย์จะอธิบายผลให้ที่คลินิก กรุณาเลือกวันนัดพบแพทย์", "lab.heldHint") : n.updated ? tr(n, "แล็บแก้ไขผลตรวจ กรุณาดูฉบับล่าสุด", "lab.updatedHint") : tr(n, "กดลิงก์เพื่อดูผล (ลิงก์ใช้ได้เฉพาะบัญชี LINE นี้)", "lab.linkHint"),
    ...(n.appointment ? [n.pack ? phrase(n.pack, "lab.apptLine", { when: noticeWhen(n, n.appointment) }) : `นัดฟังผล: ${apptWhen(n.appointment)}`] : []),
    ...(() => { const s = summaryLines(n); return s ? [s.title, ...s.rows.map((r) => `• ${r.name} ${r.value} ${r.level}`), ...s.tail] : []; })(),
    ...(n.advice && !n.held ? [n.advice] : []),
    ...(n.held ? [n.bookUrl] : [n.viewUrl, ...(n.bookLabsUrl ? [] : [n.pack ? phrase(n.pack, "lab.mineLink", { url: n.mineUrl }) : `ดูผลแล็บทั้งหมดของฉัน: ${n.mineUrl}`])]),
    n.clinic,
  ].join("\n");
}

/** ข้อความที่บันทึกในไทม์ไลน์แชทของ DocDesk (เจ้าหน้าที่เห็น) — ลิงก์เปิด PDF ฝั่งเจ้าหน้าที่ ไม่ใช่ลิงก์ LIFF ของคนไข้ */
export function staffTimelineText(n: PatientNotice, staffPdfUrl: string): string {
  const head = n.held ? "ผลตรวจออกแล้ว กรุณามาพบแพทย์" : n.updated ? "ผลแล็บของคุณมีการปรับปรุง" : "ผลแล็บของคุณออกแล้ว";
  return [
    `${head}${n.showName && n.patientName ? ` (${n.patientName})` : ""}`,
    n.held ? "พบโรค: ส่งข้อความให้มาพบแพทย์ ไม่ได้ส่งปุ่มดูผล (แพทย์แจ้งผลแล้วกด \"แพทย์แจ้งผลแล้ว\" ในหน้าผลแล็บ)" : "ส่งการ์ด \"ดูผล\" ให้คนไข้ทาง LINE แล้ว",
    ...(() => { const s = summaryLines(n); return s ? [`ผลเบื้องต้นในการ์ด: ${s.title}${s.rows.length ? ` · ${s.rows.map((r) => `${r.name} ${r.value} ${r.level}`).join(", ")}` : ""}`] : []; })(),
    ...(n.advice && !n.held ? [n.advice] : []),
    ...(n.appointment ? [`นัดฟังผล: ${apptWhen(n.appointment)}`] : ["ยังไม่มีนัดฟังผลในระบบนัด"]),
    `เจ้าหน้าที่เปิดผล: ${staffPdfUrl}`,
  ].join("\n");
}

/** ผลเบื้องต้นในการ์ด: ชื่อค่า ตัวเลข ระดับ (สีแดงเมื่อสูง/ต่ำ) */
function summaryFlex(n: PatientNotice): Record<string, unknown>[] {
  const s = summaryLines(n);
  if (!s) return [];
  if (!s.rows.length) return [{ type: "text", text: s.title, size: "sm", weight: "bold", color: "#0f7a5f", wrap: true, margin: "md" }];
  return [{
    type: "box", layout: "vertical", spacing: "xs", margin: "md", backgroundColor: "#fdf2f2", cornerRadius: "8px", paddingAll: "10px",
    contents: [
      { type: "text", text: s.title, size: "sm", weight: "bold", color: "#b91c1c", wrap: true },
      ...s.rows.map((r) => ({
        type: "box", layout: "horizontal", spacing: "sm",
        contents: [
          { type: "text", text: `• ${r.name}`, size: "sm", color: "#1f2937", flex: 5, wrap: true, gravity: "center" },
          { type: "text", text: r.value, size: "sm", color: "#1f2937", flex: 4, align: "end", wrap: true, gravity: "center" },
          { type: "text", text: r.level, size: "sm", weight: "bold", color: r.worse ? "#991b1b" : "#b91c1c", flex: 2, align: "end", gravity: "center" },
        ],
      })),
      ...s.tail.map((t) => ({ type: "text", text: t, size: "xs", color: "#6b7280", wrap: true })),
    ],
  }];
}

export function patientNoticeFlex(n: PatientNotice) {
  const head = noticeHead(n);
  const a = n.appointment;
  const body: Record<string, unknown>[] = [
    { type: "text", text: head, weight: "bold", size: "md", wrap: true, color: n.held ? "#b91c1c" : n.updated ? "#8a5200" : "#0f7a5f" },
    ...(n.showName && n.patientName ? [{ type: "text", text: n.patientName, size: "sm", weight: "bold", wrap: true }] : []),
    ...(n.held ? [{ type: "text", text: tr(n, "แพทย์จะอธิบายผลให้ที่คลินิก กรุณาเลือกวันนัดพบแพทย์", "lab.heldHint"), size: "sm", wrap: true }] : []),
    ...summaryFlex(n),
    ...(n.held ? [] : [{ type: "text", text: n.updated ? tr(n, "แล็บแก้ไขผลตรวจ กรุณากดดูฉบับล่าสุด", "lab.updatedHint") : n.bookLabsUrl ? tr(n, "กดปุ่ม \"ดูผล\" เพื่อเปิดผลตรวจในสมุดสุขภาพ (เปิดได้เฉพาะบัญชี LINE นี้)", "lab.viewHintBook") : tr(n, "กดปุ่ม \"ดูผล\" เพื่อเปิดผลตรวจ (เปิดได้เฉพาะบัญชี LINE นี้)", "lab.viewHint"), size: "xs", color: "#6b7280", wrap: true },
    ]),
    ...(n.advice && !n.held ? [{ type: "text", text: n.advice, size: "sm", weight: "bold", color: "#0f7a5f", wrap: true }] : []),
    // ส่วนนัดฟังผลมีทุกใบ: มีนัด = วันเวลา + ยืนยัน/เลื่อน · ไม่มี = ปุ่มเลือกวันนัดฟังผล
    { type: "separator", margin: "md" },
    { type: "text", text: tr(n, "นัดฟังผล", "lab.appt"), size: "xs", color: "#6b7280", margin: "md" },
    a
      ? { type: "text", text: noticeWhen(n, a), size: "sm", weight: "bold", color: "#4a63e0", wrap: true }
      // ไม่มีนัด: กล่องเหลือง ให้เห็นชัดว่าต้องเลือกวัน
      : {
        type: "box", layout: "vertical", backgroundColor: "#fff4e0", cornerRadius: "8px", paddingAll: "10px",
        contents: [
          { type: "text", text: tr(n, "ยังไม่มีนัดฟังผล", "lab.noAppt"), size: "sm", weight: "bold", color: "#8a5200", wrap: true },
          { type: "text", text: tr(n, "กด \"เลือกวันนัดฟังผล\" ด้านล่าง แล้วคลินิกจะยืนยันนัดให้", "lab.noApptHint"), size: "xs", color: "#8a5200", wrap: true },
        ],
      },
    { type: "text", text: n.clinic, size: "xxs", color: "#8a8f9c", wrap: true, margin: "md" },
  ];
  const buttons: Record<string, unknown>[] = n.held ? [] : [
    { type: "button", style: "primary", color: "#0f7a5f", height: "sm", action: { type: "uri", label: n.pack ? btn(phrase(n.pack, "lab.view")) : "ดูผล", uri: n.viewUrl } },
    // "ดูผล" เปิดในสมุดสุขภาพแล้ว (มีผลแล็บทั้งหมดในนั้น) ไม่ต้องมีปุ่มที่สอง · ไม่มีสมุด = ปุ่มผลแล็บทั้งหมดแบบเดิม
    ...(n.bookLabsUrl ? [] : [{ type: "button", style: "link", height: "sm", action: { type: "uri", label: n.pack ? btn(phrase(n.pack, "lab.mine")) : "ดูผลแล็บทั้งหมดของฉัน", uri: n.mineUrl } }]),
  ];
  // ปุ่มยืนยัน/เลื่อนนัด ใช้ postback เดิมของระบบนัด (นัดที่มี telemed_id = นัดออนไลน์ เลื่อนเองไม่ได้ จึงมีแค่ยืนยัน)
  if (a) {
    const confirm = n.pack ? btn(phrase(n.pack, "button.confirm")) : "ยืนยันนัด";
    const reschedule = n.pack ? btn(phrase(n.pack, "button.reschedule")) : "ขอเลื่อนนัด";
    buttons.push({
      type: "box", layout: "horizontal", spacing: "sm",
      contents: [
        { type: "button", style: "secondary", height: "sm", action: { type: "postback", label: confirm, data: postbackData("confirm", a.id), displayText: confirm } },
        ...(a.telemed_id ? [] : [{ type: "button", style: "secondary", height: "sm", action: { type: "postback", label: reschedule, data: postbackData("reschedule", a.id), displayText: reschedule } }]),
      ],
    });
  } else {
    buttons.push({ type: "button", style: "secondary", height: "sm", action: { type: "uri", label: n.pack ? btn(phrase(n.pack, "lab.choose")) : "เลือกวันนัดฟังผล", uri: n.bookUrl } });
  }
  const alt = n.pack
    ? `${head} · ${a ? phrase(n.pack, "lab.apptLine", { when: noticeWhen(n, a) }) : phrase(n.pack, "lab.altChoose")}`
    : `${head}${a ? ` · นัดฟังผล ${apptWhen(a)}` : " · เลือกวันนัดฟังผลได้"}`;
  return {
    type: "flex",
    altText: alt.slice(0, 400),
    contents: {
      type: "bubble", size: "kilo",
      body: { type: "box", layout: "vertical", spacing: "sm", contents: body },
      footer: { type: "box", layout: "vertical", spacing: "sm", contents: buttons },
    },
  };
}

/** แจ้งทีมในกลุ่ม LINE: ชื่อ, HN, ลิงก์ดูใน DocDesk (ไม่มีค่าผล) */
export function teamNoticeText(r: Pick<LabResult, "patient_name" | "patient_id" | "location_hn" | "ln" | "match_status" | "id">, opts: { updated: boolean; appUrl: string; reachable: boolean | null }): string {
  const hn = r.patient_id ? r.patient_id.replace(/^0+/, "") : r.location_hn?.trim() || null;
  return [
    opts.updated ? "🔄 ผลแล็บปรับปรุง (แล็บแก้ผล)" : "🧪 ผลแล็บใหม่",
    `ชื่อ: ${r.patient_name?.trim() || "-"}`,
    `HN: ${hn ?? "-"}${r.match_status === "unmatched" ? " (ยังไม่ได้จับคู่คนไข้)" : ""}`,
    ...(opts.reachable === false ? ["คนไข้ไม่ได้ผูก LINE (ไม่ได้ส่งแจ้งคนไข้)"] : []),
    `ดูผล: ${opts.appUrl.replace(/\/$/, "")}/lab-results?id=${r.id}`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// หน้ารายการ
// ---------------------------------------------------------------------------
export type LabTab = "all" | "doctor" | "unmatched" | "failed" | "nolink" | "unviewed";
export const LAB_TABS: { key: LabTab; label: string }[] = [
  { key: "all", label: "ทั้งหมด" },
  { key: "doctor", label: "รอแพทย์แจ้งผล" },
  { key: "unmatched", label: "ไม่พบ HN" },
  { key: "unviewed", label: "ยังไม่เปิดดู" },
  { key: "nolink", label: "ไม่ได้ผูก LINE" },
  { key: "failed", label: "ส่งไม่สำเร็จ" },
];
export const parseLabTab = (v: string | null | undefined): LabTab => (LAB_TABS.some((t) => t.key === v) ? (v as LabTab) : "all");

/** เงื่อนไขแท็บสำหรับ query ฐานข้อมูล (ตรงกับ inLabTab ทุกข้อ) · กรองใน SQL ก่อนแบ่งหน้า แท็บจึงถูกเสมอไม่ว่ามีกี่รายการ */
export type LabTabFilter = { col: "match_status" | "notify_status"; eq: string } | { col: "doctor_hold"; eq: boolean } | { col: "first_viewed_at" | "doctor_released_at"; isNull: true };
export function labTabFilters(tab: LabTab | null | undefined): LabTabFilter[] {
  if (tab === "doctor") return [{ col: "doctor_hold", eq: true }, { col: "doctor_released_at", isNull: true }];
  if (tab === "unmatched") return [{ col: "match_status", eq: "unmatched" }];
  if (tab === "failed") return [{ col: "notify_status", eq: "failed" }];
  if (tab === "nolink") return [{ col: "notify_status", eq: "unreachable" }];
  if (tab === "unviewed") return [{ col: "notify_status", eq: "sent" }, { col: "first_viewed_at", isNull: true }];
  return [];
}

/** หน้าผลแล็บ: จำนวนต่อหน้าเริ่มต้น (มือถือ) · บนคอมหน้าจอส่ง size ตามความสูงจอ ให้ตารางพอดีหน้าไม่มีแถบเลื่อน */
export const LAB_PAGE_SIZE = 12;
export const LAB_PAGE_SIZE_MIN = 5;
export const LAB_PAGE_SIZE_MAX = 40;
export const clampLabPageSize = (v: unknown) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(LAB_PAGE_SIZE_MAX, Math.max(LAB_PAGE_SIZE_MIN, n)) : LAB_PAGE_SIZE;
};
/** ปุ่มเลขหน้า: หน้าแรก · รอบ ๆ หน้าปัจจุบัน · หน้าสุดท้าย ส่วนที่ข้ามแสดงเป็น "gap" (…) */
export function labPageNumbers(page: number, last: number): (number | "gap")[] {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
  const keep = new Set([1, last, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((p) => keep.add(p));
  if (page >= last - 2) [last - 3, last - 2, last - 1].forEach((p) => keep.add(p));
  const nums = [...keep].filter((p) => p >= 1 && p <= last).sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  nums.forEach((p, i) => { if (i && p - nums[i - 1] > 1) out.push("gap"); out.push(p); });
  return out;
}
/** แผงขวาของแชท: ผลของคนไข้ในแชทนี้ ไม่แบ่งหน้า แต่ไม่เกิน 50 */
export const CONVERSATION_LAB_LIMIT = 50;
/** หน้าสุดท้าย (อย่างน้อย 1) */
export const lastLabPage = (total: number, size = LAB_PAGE_SIZE) => Math.max(1, Math.ceil(total / size));
/** หน้าที่ขอ → หน้าที่ใช้ได้ (1-based, ไม่เกินหน้าสุดท้ายเมื่อรู้จำนวนแล้ว) */
export const clampLabPage = (page: unknown, total?: number, size = LAB_PAGE_SIZE) => {
  const n = Math.floor(Number(page));
  const p = Number.isFinite(n) && n >= 1 ? n : 1;
  return total === undefined ? p : Math.min(p, lastLabPage(total, size));
};

export function inLabTab(r: LabResult, tab: LabTab): boolean {
  if (tab === "doctor") return heldForDoctor(r);
  if (tab === "unmatched") return r.match_status === "unmatched";
  if (tab === "failed") return r.notify_status === "failed";
  if (tab === "nolink") return r.notify_status === "unreachable";
  if (tab === "unviewed") return r.notify_status === "sent" && !r.first_viewed_at;
  return true;
}

export const NOTIFY_LABEL: Record<LabNotifyStatus, string> = {
  pending: "รอแจ้ง", sent: "แจ้งแล้ว", unreachable: "ไม่ได้ผูก LINE", failed: "ส่งไม่สำเร็จ", skipped: "ผลเก่า (ไม่แจ้ง)",
};
export const MATCH_LABEL: Record<LabMatchStatus, string> = { matched: "จับคู่อัตโนมัติ", unmatched: "ไม่พบ HN", manual: "เจ้าหน้าที่ผูกเอง" };

/** วันที่ตามเวลาไทย → ช่วงเวลา UTC สำหรับกรอง order_datetime (from ≤ t < to+1 วัน) */
export function bangkokDateRange(from: string | null | undefined, to: string | null | undefined): { gte?: string; lt?: string } {
  const ok = (d: string | null | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(`${d}T00:00:00+07:00`));
  return {
    ...(ok(from) ? { gte: new Date(Date.parse(`${from}T00:00:00+07:00`)).toISOString() } : {}),
    ...(ok(to) ? { lt: new Date(Date.parse(`${to}T00:00:00+07:00`) + 86_400_000).toISOString() } : {}),
  };
}

export interface LabSummary { today: number; unmatched: number; unviewed: number; doctor?: number }
/** การ์ดสรุป: ผลใหม่วันนี้ (เข้า DocDesk วันนี้ ไม่นับผลเก่าตอนเริ่มระบบ) · รอจับคู่ · แจ้งแล้วคนไข้ยังไม่เปิดดู */
export function labSummary(rows: Pick<LabResult, "created_at" | "notify_status" | "match_status" | "first_viewed_at">[], todayStartIso: string): LabSummary {
  const start = Date.parse(todayStartIso);
  return {
    today: rows.filter((r) => Date.parse(r.created_at) >= start && r.notify_status !== "skipped").length,
    unmatched: rows.filter((r) => r.match_status === "unmatched").length,
    unviewed: rows.filter((r) => r.notify_status === "sent" && !r.first_viewed_at).length,
  };
}

// ---------------------------------------------------------------------------
// ดึงผลเก่ารายคน (ผลก่อนเริ่มระบบ) เจ้าหน้าที่กดจากสมุดสุขภาพ
// ---------------------------------------------------------------------------
/** วันที่สั่งตรวจตามเวลาไทย */
export const labDay = (v: string | null | undefined): string | null => {
  const t = Date.parse(bmlTime(v) ?? "");
  return Number.isFinite(t) ? new Date(t + 7 * 3600_000).toISOString().slice(0, 10) : null;
};

/**
 * ผลเก่าฉบับนี้เป็นของคนไข้คนนี้ไหม
 * - แล็บอ่าน HN ได้: HN ต้องตรง และชื่อต้องไม่ต่าง ("name_diff" = HN ตรงแต่ชื่อต่าง ไม่ดึง ให้เจ้าหน้าที่ตรวจ)
 * - แล็บอ่าน HN ไม่ได้: ชื่อ-สกุลต้องตรง และสั่งตรวจวันที่คนไข้มาคลินิก (หรือวันถัดไป)
 */
export function oldLabMatch(item: { location_hn?: string | null; location_hn_extraction_status?: string | null; order_datetime?: string | null }, hn: string, name: "same" | "diff" | "unknown", visitDays: string[]): "hn" | "name" | "name_diff" | null {
  const got = labHn(item.location_hn, item.location_hn_extraction_status);
  if (got) return got !== hn ? null : name === "diff" ? "name_diff" : "hn";
  if (name !== "same") return null;
  const day = labDay(item.order_datetime);
  if (!day) return null;
  const before = new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return visitDays.includes(day) || visitDays.includes(before) ? "name" : null;
}
