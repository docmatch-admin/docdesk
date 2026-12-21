/**
 * คำแนะนำจากผลแล็บ (โรคติดเชื้อ + ภูมิคุ้มกัน + ค่าทั่วไปที่ผิดปกติ) และการ "พักผล" ที่ต้องให้แพทย์แจ้งเอง
 *
 * กติกา (แพทย์อนุมัติ 21/12/69):
 * - พบโรค (HBsAg, Anti-HCV, HIV, ซิฟิลิส, หนองใน/คลามัยเดีย/พยาธิในช่องคลอด/เริม เป็นบวก) → พักผล:
 *   ไม่ส่งปุ่มดูผล ไม่เปิด PDF/ค่าในสมุด ขึ้นว่า "ผลตรวจออกแล้ว กรุณามาพบแพทย์" จนเจ้าหน้าที่กด "แพทย์แจ้งผลแล้ว"
 * - ไม่มีภูมิไวรัสตับอักเสบบี (HBsAg ลบ + Anti-HBs < 10) → แนะนำวัคซีน 3 เข็ม · ไวรัสตับอักเสบเอ (Anti-HAV IgG ลบ) → 2 เข็ม
 * - ผลอื่นส่งตามปกติ
 */
import { levelOf, type LabValueRow } from "./lab-values-rules";
import type { LabLevel } from "./lab-values-rules";

export type StdKind = "hbsag" | "antihbs" | "antihbc" | "hav" | "hcv" | "hiv" | "syphilis" | "sti";

/** ชนิดของรายการตรวจโรคติดเชื้อจากชื่อ · ไม่ใช่ = null */
export function stdKind(name: string): StdKind | null {
  const n = name.toLowerCase();
  if (/hbs\s*ag/.test(n)) return "hbsag";
  if (/hbs\s*ab|anti[\s-]*hbs/.test(n)) return "antihbs";
  if (/hbc/.test(n)) return "antihbc";
  if (/hav/.test(n) && !/igm/.test(n)) return "hav";
  if (/hcv|hepatitis\s*c/.test(n)) return "hcv";
  if (/hiv/.test(n)) return "hiv";
  if (/vdrl|\brpr\b|tpha|syphilis|treponem/.test(n)) return "syphilis";
  if (/chlamydia|gonorr|\bngu\b|trichomon|herpes|\bhsv\b/.test(n)) return "sti";
  return null;
}

/** อ่านผลบวก/ลบจากข้อความ · Anti-HBs ใช้ตัวเลข ≥ 10 = มีภูมิ · อ่านไม่ออก = null */
export function stdResult(kind: StdKind, text: string, num: number | null): "pos" | "neg" | null {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (/\bnon[\s-]*reactive\b|\bnegative\b|\bneg\b|not detected|undetected|ไม่พบ|ลบ/.test(t)) return "neg";
  if (/\breactive\b|\bpositive\b|\bpos\b|\bdetected\b|พบ|บวก/.test(t)) return "pos";
  if (kind === "antihbs") {
    const n = num ?? Number(t.replace(/[<>≤≥=\s]/g, ""));
    if (Number.isFinite(n)) return /^</.test(t) ? "neg" : n >= 10 ? "pos" : "neg";
  }
  if (kind === "syphilis" && /^1\s*:\s*\d+/.test(t)) return "pos";
  return null;
}

/** โรค (ไม่ใช่ภูมิ): บวก = พบโรค */
const DISEASE: StdKind[] = ["hbsag", "hcv", "hiv", "syphilis", "sti"];
/** ภูมิคุ้มกัน: ลบ = ไม่มีภูมิ */
const IMMUNITY: StdKind[] = ["antihbs", "hav"];

type Val = Pick<LabValueRow, "name" | "value_text" | "value_num" | "flag" | "ref_text">;

/** ระดับของค่า (รวมโรคติดเชื้อ): พบโรค/ไม่มีภูมิ = ผิดปกติ */
export function labLevel(v: Val): LabLevel {
  const kind = stdKind(v.name);
  if (!kind) return levelOf(v);
  const r = stdResult(kind, v.value_text, v.value_num);
  if (r === null) return levelOf(v);
  if (DISEASE.includes(kind) || kind === "antihbc") return r === "pos" ? "abn" : "ok";
  return r === "neg" ? "abn" : "ok";
}

/** พบโรคที่แพทย์ต้องแจ้งผลเอง */
export function diseaseFound(values: Val[]): boolean {
  return values.some((v) => {
    const k = stdKind(v.name);
    return !!k && DISEASE.includes(k) && stdResult(k, v.value_text, v.value_num) === "pos";
  });
}

export interface LabAdvice { tone: "vaccine" | "doctor" | "good" | "info"; text: string; en: string; vaccine?: "hbv" | "hav" }

const NAME_EN: Record<StdKind, [string, string]> = {
  hbsag: ["ไวรัสตับอักเสบบี", "hepatitis B"], antihbs: ["ไวรัสตับอักเสบบี", "hepatitis B"], antihbc: ["ไวรัสตับอักเสบบี", "hepatitis B"],
  hav: ["ไวรัสตับอักเสบเอ", "hepatitis A"], hcv: ["ไวรัสตับอักเสบซี", "hepatitis C"], hiv: ["เอชไอวี", "HIV"], syphilis: ["ซิฟิลิส", "syphilis"], sti: ["โรคติดต่อทางเพศสัมพันธ์", "sexually transmitted infections"],
};

/** คำแนะนำของผลหนึ่งฉบับ (ผลที่พักไว้ไม่ต้องเรียก) · เรียงสำคัญก่อน */
export function labAdvice(values: Val[]): LabAdvice[] {
  const res = new Map<StdKind, "pos" | "neg">();
  for (const v of values) {
    const k = stdKind(v.name);
    if (!k) continue;
    const r = stdResult(k, v.value_text, v.value_num);
    if (r && !(res.get(k) === "pos")) res.set(k, r);
  }
  const out: LabAdvice[] = [];
  const hbs = res.get("hbsag"), ab = res.get("antihbs"), core = res.get("antihbc");
  if (hbs !== "pos") {
    if (ab === "neg") out.push({ tone: "vaccine", vaccine: "hbv", text: "ยังไม่มีภูมิคุ้มกันไวรัสตับอักเสบบี แนะนำฉีดวัคซีน 3 เข็ม", en: "No immunity to hepatitis B yet. A 3-dose vaccine is recommended." });
    else if (ab === "pos") out.push({ tone: "good", text: "มีภูมิคุ้มกันไวรัสตับอักเสบบีแล้ว", en: "You are immune to hepatitis B." });
    else if (hbs === "neg") out.push({ tone: "info", text: "ไม่พบเชื้อไวรัสตับอักเสบบี ควรตรวจภูมิคุ้มกัน (Anti-HBs) เพื่อดูว่าต้องฉีดวัคซีนหรือไม่", en: "No hepatitis B infection found. Check your immunity (Anti-HBs) to see if you need the vaccine." });
    if (hbs === "neg" && core === "pos") out.push({ tone: "doctor", text: "เคยติดเชื้อไวรัสตับอักเสบบีมาก่อน ควรปรึกษาแพทย์", en: "You have had hepatitis B before. Please talk to the doctor." });
  }
  if (res.get("hav") === "neg") out.push({ tone: "vaccine", vaccine: "hav", text: "ยังไม่มีภูมิคุ้มกันไวรัสตับอักเสบเอ แนะนำฉีดวัคซีน 2 เข็ม", en: "No immunity to hepatitis A yet. A 2-dose vaccine is recommended." });
  if (res.get("hav") === "pos") out.push({ tone: "good", text: "มีภูมิคุ้มกันไวรัสตับอักเสบเอแล้ว", en: "You are immune to hepatitis A." });

  // ค่าทั่วไป (ไม่ใช่โรคติดเชื้อ) ที่สูงหรือต่ำกว่าเกณฑ์
  const general = values.filter((v) => !stdKind(v.name)).map((v) => ({ name: v.name, l: levelOf(v) })).filter((x) => x.l !== "ok");
  if (general.length) {
    const names = general.slice(0, 3).map((x) => x.name);
    const more = general.length > 3 ? ` และอีก ${general.length - 3} รายการ` : "";
    const moreEn = general.length > 3 ? ` and ${general.length - 3} more` : "";
    out.push({ tone: "doctor", text: `${names.join(", ")}${more} อยู่นอกเกณฑ์ ควรพบแพทย์เพื่อปรับการดูแล`, en: `${names.join(", ")}${moreEn} out of range. Please see the doctor about your care.` });
  }

  // ผลลบของโรค: บอกสั้น ๆ
  for (const k of ["hcv", "hiv", "syphilis", "sti"] as StdKind[]) {
    if (res.get(k) === "neg") out.push({ tone: "good", text: `ไม่พบเชื้อ${NAME_EN[k][0]}`, en: `No ${NAME_EN[k][1]} found.` });
  }
  return out;
}

/** บรรทัดเดียวสำหรับข้อความแจ้งผลทาง LINE (เฉพาะคำแนะนำวัคซีน) */
export function adviceLine(advice: LabAdvice[], lang: "th" | "en"): string | null {
  const v = advice.filter((a) => a.vaccine);
  if (!v.length) return null;
  return lang === "en"
    ? `Advice: ${v.map((a) => (a.vaccine === "hbv" ? "hepatitis B" : "hepatitis A")).join(" and ")} vaccine recommended`
    : `คำแนะนำ: ควรฉีดวัคซีน${v.map((a) => (a.vaccine === "hbv" ? "ไวรัสตับอักเสบบี" : "ไวรัสตับอักเสบเอ")).join(" และ")}`;
}
