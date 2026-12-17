// ค่าผลแล็บที่อ่านจากภาพ PDF (ฟังก์ชันล้วน ไม่มี I/O) · เทสต์ด้วย node ได้
// ข้อมูลที่ส่งให้โมเดล: เฉพาะตารางค่า (ปิดกรอบชื่อ/HN ก่อนส่ง) ดู maskRect
import { normalizePersonName } from "./appointment-rules";

export type LabFlag = "H" | "L" | "HH" | "LL" | "R" | "A";
export type LabLevel = "ok" | "high" | "veryHigh" | "low" | "abn";

export interface LabValueRow {
  page: number; sort: number;
  section: string | null; name: string; specimen: string | null; method: string | null;
  value_text: string; value_num: number | null; flag: LabFlag | null; ref_text: string | null; unit: string | null;
}

const clean = (v: unknown, max: number): string => (typeof v === "string" || typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);
const orNull = (s: string) => (s ? s : null);

/** ตัวเลขล้วน (6.7 / 1,200 / -0.5) = ตัวเลข · มีเครื่องหมาย < > หรือข้อความ = null (เก็บเป็นข้อความ) */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function normalizeFlag(v: unknown): LabFlag | null {
  const t = clean(v, 4).toUpperCase();
  return (["H", "L", "HH", "LL", "R", "A"] as string[]).includes(t) ? (t as LabFlag) : null;
}

/** คำตอบของโมเดล → แถวค่า · ตัดแถวที่ไม่มีชื่อหรือไม่มีผล · ไม่เกิน 150 แถวต่อหน้า */
export function parseModelRows(json: unknown, page: number): LabValueRow[] {
  const list = (json && typeof json === "object" ? (json as Record<string, unknown>).results : null) as unknown;
  const out: LabValueRow[] = [];
  for (const x of Array.isArray(list) ? list : []) {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const name = clean(o.name, 80), value = clean(o.result ?? o.value, 60);
    if (!name || !value) continue;
    out.push({
      page, sort: out.length,
      section: orNull(clean(o.section, 60)), name, specimen: orNull(clean(o.specimen, 30)), method: orNull(clean(o.method, 30)),
      value_text: value, value_num: parseNumber(value), flag: normalizeFlag(o.flag), ref_text: orNull(clean(o.ref, 40)), unit: orNull(clean(o.unit, 24)),
    });
    if (out.length >= 150) break;
  }
  return out;
}

/** โรคติดต่อ/เชื้อ (ซิฟิลิส HIV ตับอักเสบ ฯลฯ) · ขึ้นในสมุดได้ แต่ไม่ขึ้นเป็นกราฟ/แจ้งเตือนในหน้าแรก */
export const STD_TEST = /vdrl|\brpr\b|tpha|syphilis|hiv|hbs\s*ag|hbs\s*ab|anti[\s-]*hbs|hbc|hcv|hepatitis|chlamydia|gonorr|\bngu\b|trichomon|herpes|\bhsv\b/i;
export const isStdTest = (name: string) => STD_TEST.test(name);

/** แสดงแนวโน้มได้: เป็นตัวเลขและไม่ใช่กลุ่มโรคติดต่อ */
export const trendable = (v: Pick<LabValueRow, "name" | "value_num">) => v.value_num != null && !isStdTest(v.name);

const squash = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[\s.]+/g, "");

/** ช่วงค่าอ้างอิงตัวเลขจากข้อความแล็บ: "4.0 - 10.0", "< 200", "> 60" · อ่านไม่ได้ = ไม่มีทั้งสองด้าน */
export function refRange(ref: string | null | undefined): { lo: number | null; hi: number | null } {
  const t = (ref ?? "").replace(/,/g, "").trim();
  let m = t.match(/^(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: Number(m[1]), hi: Number(m[2]) };
  m = t.match(/^(?:<|≤|<=)\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: null, hi: Number(m[1]) };
  m = t.match(/^(?:>|≥|>=)\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: Number(m[1]), hi: null };
  return { lo: null, hi: null };
}
/** เกินค่าบนของค่าอ้างอิงตั้งแต่ 1.5 เท่า = สูงมาก */
export const VERY_HIGH_FACTOR = 1.5;

/**
 * ระดับของค่า 4 ระดับ (+ abn สำหรับค่าข้อความ):
 * - HH หรือสูงและถึง 1.5 เท่าของค่าบน = สูงมาก · H = สูง · L/LL = ต่ำ · A/R = ผิดปกติ
 * - ไม่มีป้ายแต่เป็นตัวเลขและมีช่วงอ้างอิง: เทียบช่วงเอง
 * - ค่าข้อความที่ต่างจากค่าอ้างอิงที่เป็นข้อความ (เช่น Leucocytes 3+ กับ Negative) = abn · ไม่มีค่าอ้างอิง = ok
 */
export function levelOf(v: Pick<LabValueRow, "value_text" | "value_num" | "flag" | "ref_text">): LabLevel {
  const { lo, hi } = refRange(v.ref_text);
  const veryHigh = v.value_num != null && hi != null && hi > 0 && v.value_num >= hi * VERY_HIGH_FACTOR;
  if (v.flag === "HH") return "veryHigh";
  if (v.flag === "H") return veryHigh ? "veryHigh" : "high";
  if (v.flag === "L" || v.flag === "LL") return "low";
  if (v.flag === "A" || v.flag === "R") return "abn";
  if (v.value_num != null) {
    if (veryHigh) return "veryHigh";
    if (hi != null && v.value_num > hi) return "high";
    if (lo != null && v.value_num < lo) return "low";
    return "ok";
  }
  // ค่าอ้างอิงที่เป็นแค่ขีด "-" = ไม่มีเกณฑ์ ไม่ใช่เกณฑ์ที่ต้องตรง
  if (v.ref_text && !/^[\s\-–—]+$/.test(v.ref_text) && squash(v.value_text) !== squash(v.ref_text) && !/\d/.test(v.ref_text)) return "abn";
  return "ok";
}

/** HN ตรงกันเมื่อเทียบเฉพาะตัวเลขและตัดศูนย์นำหน้า ("790" = "000000790") */
export const hnSame = (a: string | null | undefined, b: string | null | undefined) => {
  const n = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return !!n(a) && n(a) === n(b);
};

/** ชื่อจากแล็บเทียบชื่อในระบบ (ตัดคำนำหน้า/ช่องว่าง) · ไม่มีชื่อฝั่งใดฝั่งหนึ่ง = unknown */
export function nameCheck(labName: string | null | undefined, ourName: string | null | undefined): "same" | "diff" | "unknown" {
  const a = normalizePersonName(labName ?? ""), b = normalizePersonName(ourName ?? "");
  if (!a || !b) return "unknown";
  return a === b || a.includes(b) || b.includes(a) ? "same" : "diff";
}

/** ผลที่จะขึ้นสมุดอัตโนมัติ ต้อง HN ตรง (แล็บอ่านได้และจับคู่แล้ว) และชื่อไม่ต่างกัน · อย่างอื่นรอเจ้าหน้าที่ตรวจ */
export function autoApprove(opts: { patientId: string | null; locationHn: string | null; hnStatus: string | null; labName: string | null; ourName: string | null }): { ok: boolean; reason: string | null } {
  if (!opts.patientId) return { ok: false, reason: "ยังไม่ได้จับคู่คนไข้" };
  if (opts.locationHn && !hnSame(opts.locationHn, opts.patientId)) return { ok: false, reason: "HN จากแล็บไม่ตรงกับคนไข้ที่จับคู่" };
  if (!opts.locationHn && opts.hnStatus && opts.hnStatus !== "ok") return { ok: false, reason: "แล็บอ่าน HN จากใบไม่ได้ (จับคู่โดยเจ้าหน้าที่)" };
  if (nameCheck(opts.labName, opts.ourName) === "diff") return { ok: false, reason: "ชื่อจากแล็บต่างจากชื่อคนไข้ในระบบ" };
  return { ok: true, reason: null };
}

// ---------------------------------------------------------------------------
// ภาพ: ดึง JPEG จาก PDF แบบสแกน · ปิดกรอบชื่อ/HN ก่อนส่งให้ AI
// ---------------------------------------------------------------------------
/** PDF ของแล็บ 1 หน้า = ภาพ JPEG 1 ภาพ (ไม่มีข้อความ/ฟอนต์) · คืน JPEG ตามลำดับในไฟล์ */
export function extractJpegs(pdf: Buffer): Buffer[] {
  const out: Buffer[] = [];
  let at = 0;
  for (;;) {
    const s = pdf.indexOf("stream", at, "latin1");
    if (s < 0) break;
    let start = s + 6;
    if (pdf[start] === 0x0d) start++;
    if (pdf[start] === 0x0a) start++;
    const end = pdf.indexOf("endstream", start, "latin1");
    if (end < 0) break;
    if (pdf[start] === 0xff && pdf[start + 1] === 0xd8 && pdf[start + 2] === 0xff) {
      let e = end;
      while (e > start && (pdf[e - 1] === 0x0a || pdf[e - 1] === 0x0d)) e--;
      out.push(pdf.subarray(start, e));
    }
    at = end + 9;
  }
  return out;
}

/** กรอบที่ต้องปิด (สัดส่วนของหน้า) = บล็อกชื่อ/อายุ/HN/วันที่เก็บตัวอย่างมุมขวาบนของแบบฟอร์ม Bangkok Laboratory · สัดส่วนหน้าไม่ใช่ A4 = null (ไม่ส่ง) */
export const MASK_FRACTION = { x0: 0.47, x1: 0.98, y0: 0.015, y1: 0.175 } as const;
export function maskRect(width: number, height: number): { left: number; top: number; width: number; height: number } | null {
  if (!width || !height || width < 600) return null;
  const ratio = height / width;
  if (ratio < 1.3 || ratio > 1.55) return null;
  const f = MASK_FRACTION;
  return { left: Math.floor(width * f.x0), top: Math.floor(height * f.y0), width: Math.ceil(width * (f.x1 - f.x0)), height: Math.ceil(height * (f.y1 - f.y0)) };
}

export const VISION_SYSTEM = "You read scanned laboratory report tables. Output JSON only. Never guess: copy text exactly as printed.";
export const VISION_PROMPT = `This image is a laboratory report page (the patient identity box is blacked out on purpose).
Extract every result row of the table (columns: Test Name, Specimen, Method, Result, flag letter, Reference Range, Unit).
Return {"results":[{"section":"nearest bold heading above, e.g. HEMATOLOGY / CHEMISTRY / Urine Analysis","name":"test name exactly as printed","specimen":"","method":"","result":"exact printed result e.g. 6.7, Negative, 3+, 5-10","flag":"H, L, HH, LL, R or empty","ref":"reference range exactly as printed, empty if none","unit":"unit as printed, empty if none"}]}.
Rules: keep the order of rows; one entry per row; skip pure heading rows; do not invent or convert numbers; do not output patient names; flag is the single letter printed between Result and Reference Range, empty if none; if the page has no result rows return {"results":[]}.`;

export const sectionsOf = <T extends { section: string | null }>(rows: T[]): { section: string; rows: T[] }[] => {
  const out: { section: string; rows: T[] }[] = [];
  for (const r of rows) {
    const key = r.section ?? "";
    const last = out[out.length - 1];
    if (last && last.section === key) last.rows.push(r); else out.push({ section: key, rows: [r] });
  }
  return out;
};
