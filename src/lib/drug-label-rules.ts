import { dmy, dmyCE } from "./date-format";
import { COMPLETE_COURSE_NOTE, isOral, splitMethod, TIME_PRESETS, type Meal } from "./health-book-staff-rules";
import { usageToEnglish } from "./health-i18n";

/**
 * ฉลากยา 80 × 50 มม. แนวนอน (สติกเกอร์ความร้อน ขาวดำ · 1 ยา = 1 ดวง)
 * ตามประกาศกระทรวงสาธารณสุข เรื่อง มาตรฐานการให้บริการของสถานพยาบาลเกี่ยวกับฉลากบรรจุยา พ.ศ. 2565 ข้อ 4:
 *  1 ชื่อ ที่อยู่ และเบอร์โทรสถานพยาบาล · 2 ชื่อ-สกุลผู้ป่วย HN วันที่จ่ายยา · 3 ชื่อยา (ชื่อสามัญทางยาภาษาไทย)
 *  4 รูปแบบ ความแรง จำนวนที่จ่าย · 5 วิธีใช้ · 6 ข้อบ่งใช้ · 7 คำเตือนอย่างน้อย 1 ข้อ · 8 วันหมดอายุ (เว้นได้ถ้าแผง/กล่องมี)
 * วิธีใช้พิมพ์เป็นข้อความล้วน ไม่มีช่องถมดำ · ฉลากอังกฤษ (คนไข้ต่างชาติ) ยังคงชื่อสามัญภาษาไทยไว้ตามกฎ
 */
export type LabelLang = "th" | "en";

/** ความยาวสูงสุดของแต่ละช่อง: คำเตือนไม่เกิน 2 บรรทัดบนฉลาก 80 × 50 มม. */
export const LABEL_LIMITS = { thName: 60, formTh: 30, formEn: 30, indTh: 40, indEn: 45, warnTh: 80, warnEn: 110 } as const;
export type LabelTextField = keyof typeof LABEL_LIMITS;
export const LABEL_TEXT_FIELDS = Object.keys(LABEL_LIMITS) as LabelTextField[];

/** ข้อมูลฉลากรายตัวยา (ตาราง hb_drug_labels) */
export interface DrugLabelInfo {
  icode: string;
  name: string;
  thName: string; formTh: string; formEn: string;
  indTh: string; indEn: string; warnTh: string; warnEn: string;
  repack: boolean;
  lastExp: string | null;
  /** false = AI ร่างไว้ รอเจ้าหน้าที่ตรวจและยืนยัน */
  confirmed: boolean;
}

/** ยาในสมุดที่จะพิมพ์ฉลาก + จำนวนที่จ่ายจาก iService */
export interface LabelMed {
  id: string; name: string; icode: string | null; vn: string | null;
  dose: string | null; method: string | null; meal: Meal; times: string[]; prn: boolean; altDay: boolean; note: string | null;
  qty: number | null; unit: string | null;
}

export interface LabelHeader { clinicTh: string; clinicEn: string; address: string; addressEn: string; phone: string; patient: string; hn: string; date: string }

/** หน่วยจาก iService → คำนับ (ไทย · อังกฤษเอกพจน์ · พหูพจน์) */
const UNITS: [RegExp, string, string, string][] = [
  [/^(TAB|TABS|TABLET|TABLETS|เม็ด)$/i, "เม็ด", "tablet", "tablets"],
  [/^(CAP|CAPS|CAPSULE|CAPSULES|แคปซูล)$/i, "แคปซูล", "capsule", "capsules"],
  [/^(BOT|BOTT|BOTTLE|ขวด)$/i, "ขวด", "bottle", "bottles"],
  [/^(TUBE|TUB|หลอด)$/i, "หลอด", "tube", "tubes"],
  [/^(SAC|SACHET|ซอง)$/i, "ซอง", "sachet", "sachets"],
  [/^(AMP|แอมป์|หลอดแก้ว)$/i, "หลอด", "ampoule", "ampoules"],
  [/^(VIAL|ไวแอล)$/i, "ขวด", "vial", "vials"],
  [/^(SUPP|เหน็บ)$/i, "เม็ด", "suppository", "suppositories"],
  [/^(INH|INHALER|หลอดพ่น)$/i, "หลอด", "inhaler", "inhalers"],
];
const unitOf = (unit: string | null) => UNITS.find(([re]) => re.test((unit ?? "").trim()));

/** รูปแบบยาเริ่มต้นจากหน่วย (ใช้เมื่อ AI ร่างไม่ได้) */
export function formFromUnit(unit: string | null): { th: string; en: string } {
  const u = unitOf(unit);
  if (!u) return { th: "", en: "" };
  const th = u[1] === "เม็ด" ? (u[2] === "suppository" ? "ยาเหน็บ" : "ยาเม็ด") : u[1] === "แคปซูล" ? "ยาแคปซูล" : u[2] === "inhaler" ? "ยาสูดพ่น" : "";
  return { th, en: th ? u[2] : "" };
}

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
/** "60 เม็ด" · "60 tablets" */
export function qtyText(qty: number | null, unit: string | null, lang: LabelLang): string {
  if (qty == null || !Number.isFinite(qty) || qty <= 0) return "";
  const u = unitOf(unit);
  if (lang === "th") return `${fmtNum(qty)} ${u ? u[1] : (unit ?? "").trim()}`.trim();
  return `${fmtNum(qty)} ${u ? (qty === 1 ? u[2] : u[3]) : (unit ?? "").trim().toLowerCase()}`.trim();
}

/** วันหมดอายุที่เจ้าหน้าที่พิมพ์: วว/ดด/ปป (ปี พ.ศ. 2 หลัก) */
export function validExp(s: string | null | undefined): boolean {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec((s ?? "").trim());
  if (!m) return false;
  const d = Number(m[1]), mo = Number(m[2]);
  return d >= 1 && d <= 31 && mo >= 1 && mo <= 12;
}
/** "30/06/71" (พ.ศ.) → "30/06/2028" (ค.ศ. สำหรับฉลากอังกฤษ) */
export function expCE(s: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(s.trim());
  return m ? `${m[1]}/${m[2]}/${2500 + Number(m[3]) - 543}` : s;
}
/** พิมพ์ 30062571 / 30-06-71 / 3/6/71 → 30/06/71 */
export function normalizeExp(s: string): string {
  const t = s.trim().replace(/[.\-\s]/g, "/");
  const parts = t.split("/").filter(Boolean);
  if (parts.length === 3) {
    const [d, m, y] = parts;
    const yy = y.length === 4 ? y.slice(2) : y;
    if (/^\d{1,2}$/.test(d) && /^\d{1,2}$/.test(m) && /^\d{2}$/.test(yy)) return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${yy}`;
  }
  const digits = t.replace(/\D/g, "");
  if (digits.length === 6) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  if (digits.length === 8) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(6)}`;
  return s.trim();
}

const SLOT_EN: Record<string, string> = { "08:00": "morning", "12:00": "noon", "18:00": "evening", "21:00": "bedtime" };
const slotsOf = (times: string[]) => [...times].sort().map((t) => TIME_PRESETS.find((p) => p.time === t)?.label ?? t);
const slotsEnOf = (times: string[]) => [...times].sort().map((t) => SLOT_EN[t] ?? t);

/** ขนาดยาเป็นอังกฤษ: "1 เม็ด" → "1 tablet" · "1-2 หยด" → "1-2 drops" · capsule = ยาแคปซูลที่บันทึกเป็นเม็ด */
const DOSE_EN: Record<string, [string, string]> = {
  "เม็ด": ["tablet", "tablets"], "แคปซูล": ["capsule", "capsules"], "ช้อนชา": ["teaspoon", "teaspoons"], "ช้อนโต๊ะ": ["tablespoon", "tablespoons"],
  "ซีซี": ["mL", "mL"], "มล.": ["mL", "mL"], "หยด": ["drop", "drops"], "ที": ["puff", "puffs"], "ซอง": ["sachet", "sachets"],
};
export function doseEn(dose: string | null, formEn = ""): string {
  const t = (dose ?? "").trim();
  if (!t) return "";
  const m = /^([\d.\/½¼¾]+(?:\s*[-–]\s*[\d.\/½¼¾]+)?)\s*(\S+)?\s*(.*)$/.exec(t);
  if (!m || !m[2] || !DOSE_EN[m[2]]) return t;
  let [one, many] = DOSE_EN[m[2]];
  if (m[2] === "เม็ด" && /capsule/i.test(formEn)) [one, many] = DOSE_EN["แคปซูล"];
  const n = m[1].replace(/\s/g, "");
  const rest = m[3] ? ` ${usageToEnglish(m[3])}` : "";
  return `${n} ${n === "1" || n === "½" || n === "1/2" || n === "0.5" ? one : many}${rest}`;
}

const EYE: Record<string, string> = { "ขวา": "the right eye", "ซ้าย": "the left eye", "ทั้ง 2 ข้าง": "both eyes", "ข้างที่เป็น": "the affected eye", "": "the affected eye" };
const EAR: Record<string, string> = { "ขวา": "the right ear", "ซ้าย": "the left ear", "ทั้ง 2 ข้าง": "both ears", "ข้างที่เป็น": "the affected ear", "": "the affected ear" };
const NOSE: Record<string, string> = { "2 ข้าง": "each nostril", "1 ข้าง": "one nostril", "": "each nostril" };
function howEn(method: string | null, d: string): string {
  const { method: mt, side } = splitMethod(method);
  const dose = d ? `${d} ` : "";
  switch (mt) {
    case "รับประทาน": return `Take ${d || "as directed"}`;
    case "อม": return `Dissolve ${dose}in the mouth`;
    case "จิบ": return `Sip ${d || "as directed"}`;
    case "หยอดตา": return `Put ${dose}in ${EYE[side] ?? EYE[""]}`;
    case "ป้ายตา": return `Apply ${dose}to ${EYE[side] ?? EYE[""]}`;
    case "หยอดหู": return `Put ${dose}in ${EAR[side] ?? EAR[""]}`;
    case "ทาบางๆ เฉพาะที่": return "Apply thinly to the affected area";
    case "ป้ายแผลในปาก": return "Apply to mouth ulcers";
    case "พ่นจมูก": return `Spray ${dose}into ${NOSE[side] ?? NOSE[""]}`;
    case "สูดพ่น": return `Inhale ${d || "as directed"}`;
    case "เหน็บทวาร": return `Insert ${d || "1"} rectally`;
    default: return (method ?? "").trim();
  }
}
const TIMES_EN = ["", "once", "twice", "3 times", "4 times", "5 times", "6 times"];

/** ข้อความแต่ละบรรทัดบนฉลาก (ฝั่งหน้าจอใช้วาดพรีวิวและพิมพ์ · ข้อมูลชุดเดียวกัน) */
export interface LabelView {
  lang: LabelLang;
  clinic: string; phone: string; address: string; patient: string; hnDate: string;
  drug: string; qty: string; formLine: string; expText: string;
  how: string; when: string; note: string;
  indLabel: string; ind: string; warnLabel: string; warn: string;
}

export function labelView(med: LabelMed, info: DrugLabelInfo, h: LabelHeader, lang: LabelLang, exp = "", noteEn = ""): LabelView {
  const en = lang === "en";
  const oral = isOral(med.method);
  const n = med.prn ? 0 : med.times.length;
  const dose = (med.dose ?? "").trim();
  // บรรทัดวิธีใช้ 1: ใช้อย่างไร ครั้งละเท่าไร วันละกี่ครั้ง
  const howTh = (oral ? `รับประทาน${dose ? `ครั้งละ ${dose}` : ""}` : `${(med.method ?? "").trim()}${dose ? ` ครั้งละ ${dose}` : ""}`) + (n ? ` วันละ ${n} ครั้ง` : "");
  const howE = howEn(med.method, doseEn(dose, info.formEn)) + (n ? `, ${TIMES_EN[n] ?? `${n} times`} a day` : "");
  // บรรทัดวิธีใช้ 2: ก่อน/หลังอาหาร · มื้อ · เมื่อมีอาการ · วันเว้นวัน
  const meal = oral && med.meal ? (en ? (med.meal === "before" ? "Before meals" : "After meals") : med.meal === "before" ? "ก่อนอาหาร" : "หลังอาหาร") : "";
  const when = med.prn
    ? (en ? "When needed" : "เมื่อมีอาการ")
    : en
      ? [meal, slotsEnOf(med.times).join(", ")].filter(Boolean).join(meal ? ": " : "")
      : [meal, slotsOf(med.times).join(" · ")].filter(Boolean).join(" ");
  const alt = med.altDay ? (en ? "every other day" : "วันเว้นวัน") : "";
  const note = (med.note ?? "").trim();
  const noteText = !note ? "" : !en ? note : noteEn.trim() || (note === COMPLETE_COURSE_NOTE ? "Finish the whole course" : usageToEnglish(note));
  // EXP: มีวันที่ (จากระบบยาหรือที่เจ้าหน้าที่ใส่) พิมพ์เสมอ · ไม่มี: ยาแบ่งบรรจุต้องใส่ ยาทั้งแผงดูที่แผง
  const e = validExp(exp) ? exp.trim() : "";
  const expTxt = e ? (en ? expCE(e) : e) : info.repack ? "__/__/__" : en ? "see pack" : "ดูที่แผงยา";
  return {
    lang,
    clinic: en ? h.clinicEn || h.clinicTh : h.clinicTh,
    phone: `${en ? "Tel" : "โทร"} ${h.phone}`.trim(),
    address: en ? h.addressEn || h.address : h.address,
    patient: h.patient,
    hnDate: `HN ${h.hn} · ${en ? dmyCE(h.date) : dmy(h.date)}`,
    drug: med.name.toUpperCase(),
    qty: qtyText(med.qty, med.unit, lang),
    formLine: [info.thName, en ? info.formEn : info.formTh].filter(Boolean).join(" · "),
    expText: `EXP ${expTxt}`,
    how: en ? howE : howTh,
    when: [when, alt].filter(Boolean).join(en ? ", " : " · "),
    note: noteText,
    indLabel: en ? "For:" : "ข้อบ่งใช้:", ind: en ? info.indEn : info.indTh,
    warnLabel: en ? "Warning:" : "คำเตือน:", warn: en ? info.warnEn : info.warnTh,
  };
}

/** สิ่งที่ยังขาดก่อนพิมพ์ได้ (ว่าง = พร้อมพิมพ์) */
export function labelMissing(info: DrugLabelInfo | null, lang: LabelLang, exp: string): string[] {
  if (!info) return ["ข้อมูลยา"];
  const out: string[] = [];
  if (!info.confirmed) out.push("ยืนยันข้อมูล");
  if (!info.thName.trim()) out.push("ชื่อสามัญไทย");
  if (!(lang === "en" ? info.formEn : info.formTh).trim()) out.push("รูปแบบยา");
  if (!(lang === "en" ? info.indEn : info.indTh).trim()) out.push("ข้อบ่งใช้");
  if (!(lang === "en" ? info.warnEn : info.warnTh).trim()) out.push("คำเตือน");
  if (info.repack && !validExp(exp)) out.push("วันหมดอายุ");
  return out;
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** ค่าที่เจ้าหน้าที่ส่งมาแก้ข้อมูลฉลาก → ค่าที่บันทึกได้ (ยาวเกิน = ข้อความผิด) */
export function checkLabelInput(b: Record<string, unknown>): { error: string } | { value: Partial<Omit<DrugLabelInfo, "icode" | "name" | "confirmed">> } {
  const value: Partial<Omit<DrugLabelInfo, "icode" | "name" | "confirmed">> = {};
  const names: Record<LabelTextField, string> = { thName: "ชื่อสามัญไทย", formTh: "รูปแบบยา", formEn: "รูปแบบยา (อังกฤษ)", indTh: "ข้อบ่งใช้", indEn: "ข้อบ่งใช้ (อังกฤษ)", warnTh: "คำเตือน", warnEn: "คำเตือน (อังกฤษ)" };
  for (const k of LABEL_TEXT_FIELDS) {
    if (b[k] === undefined) continue;
    if (typeof b[k] !== "string") return { error: `${names[k]} ไม่ถูกต้อง` };
    const t = (b[k] as string).replace(/\s+/g, " ").trim();
    if (t.length > LABEL_LIMITS[k]) return { error: `${names[k]} ยาวเกินไป (ไม่เกิน ${LABEL_LIMITS[k]} ตัวอักษร)` };
    value[k] = t;
  }
  if (b.repack !== undefined) value.repack = b.repack === true;
  if (b.lastExp !== undefined && b.lastExp !== null && b.lastExp !== "") {
    const e = normalizeExp(String(b.lastExp));
    if (!validExp(e)) return { error: "วันหมดอายุต้องเป็น วว/ดด/ปป เช่น 30/06/71" };
    value.lastExp = e;
  }
  return { value };
}

/** คำสั่งให้ AI ร่างข้อมูลฉลาก (ส่งเฉพาะชื่อยาและหน่วย ไม่มีข้อมูลคนไข้) */
export const LABEL_AI_SYSTEM = [
  "You draft Thai pharmacy dispensing-label fields for one drug, following the Thai MOPH 2022 drug container label standard.",
  "Return JSON only with keys: thName, formTh, formEn, indTh, indEn, warnTh, warnEn.",
  `thName: the Thai generic name written in Thai script (e.g. "เมทฟอร์มิน"), no strength, max ${LABEL_LIMITS.thName} chars.`,
  `formTh: Thai dosage form such as "ยาเม็ด", "ยาแคปซูล", "ยาน้ำ", "ยาครีม"; formEn: "tablet", "capsule", "syrup", "cream". Max ${LABEL_LIMITS.formTh} chars each.`,
  `indTh: short plain-Thai indication for patients, max ${LABEL_LIMITS.indTh} chars. indEn: same in English, max ${LABEL_LIMITS.indEn} chars.`,
  `warnTh: the single most important patient warning or precaution in plain Thai, max ${LABEL_LIMITS.warnTh} chars. warnEn: same in English, max ${LABEL_LIMITS.warnEn} chars.`,
  "Be accurate and conservative; a clinician will check every field before it is printed. Do not include dosing directions.",
].join("\n");

export function labelAiUser(name: string, unit: string | null): string {
  return `Drug: ${name.toUpperCase()}${unit ? `\nDispensing unit: ${unit}` : ""}`;
}

/** คำตอบ AI → ช่องฉลาก (ตัดตามความยาวสูงสุด · ช่องที่ไม่มี = ว่าง) */
export function parseLabelDraft(raw: unknown): Pick<DrugLabelInfo, LabelTextField> {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = {} as Pick<DrugLabelInfo, LabelTextField>;
  for (const k of LABEL_TEXT_FIELDS) out[k] = clean(o[k], LABEL_LIMITS[k]);
  return out;
}
