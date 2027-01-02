/**
 * สมุดสุขภาพ ฝั่งเจ้าหน้าที่: กติกาที่ใช้ได้ทั้งหน้าเว็บและ server (ไม่มี I/O) · ทดสอบใน scripts/health-book-staff.test.mjs
 */
import { dmy } from "./date-format";
import { isTime, medDueOn, SLOT_PRESETS, type MedLite } from "./health-book-rules";

const TH_WEEKDAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** "17 ธ.ค. 2569" */
export function thDateFull(day: string): string {
  return dmy(day);
}
/** "พ. 23 ธ.ค. 2569" */
export const thDateWeekday = (day: string) => `${TH_WEEKDAY[weekday(day)]} ${thDateFull(day)}`;
/** "17 ธ.ค." (ปีเดียวกับ today) หรือ "17 ธ.ค. 68" */
export function thDateShort(day: string, today: string): string {
  void today;
  return dmy(day);
}
/** "วันนี้ 07:40" · "เมื่อวาน 20:10" · "15 ธ.ค. 08:00" (เวลาไทย) */
export function whenShort(iso: string, today: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3600_000).toISOString();
  const day = d.slice(0, 10), t = d.slice(11, 16);
  if (day === today) return `วันนี้ ${t}`;
  if (day === addDays(today, -1)) return `เมื่อวาน ${t}`;
  return `${thDateShort(day, today)} ${t}`;
}

// ---------------------------------------------------------------------------
// กำหนดวิธีใช้ยา (แบบหน้าสั่งยาของเทเลเมด)
// ---------------------------------------------------------------------------
export type Meal = "before" | "after" | null;
export const MEAL_OPTIONS: { value: "after" | "before" | ""; label: string }[] = [
  { value: "after", label: "หลังอาหาร" }, { value: "before", label: "ก่อนอาหาร" }, { value: "", label: "ไม่ระบุ" },
];
export const TIME_PRESETS = SLOT_PRESETS.map((p) => ({ time: p.time, label: p.label }));

/** วิธีใช้ · sides = ข้างที่ต้องเลือก · oral = มีก่อน/หลังอาหาร */
export const METHODS: { key: string; label: string; sides?: string[]; oral?: boolean }[] = [
  { key: "รับประทาน", label: "รับประทาน", oral: true },
  { key: "อม", label: "อม" },
  { key: "จิบ", label: "จิบ" },
  { key: "หยอดตา", label: "หยอดตา", sides: ["ข้างที่เป็น", "ขวา", "ซ้าย", "ทั้ง 2 ข้าง"] },
  { key: "ป้ายตา", label: "ป้ายตา", sides: ["ข้างที่เป็น", "ขวา", "ซ้าย", "ทั้ง 2 ข้าง"] },
  { key: "หยอดหู", label: "หยอดหู", sides: ["ข้างที่เป็น", "ขวา", "ซ้าย", "ทั้ง 2 ข้าง"] },
  { key: "ทาบางๆ เฉพาะที่", label: "ทา" },
  { key: "ป้ายแผลในปาก", label: "ป้ายแผลในปาก" },
  { key: "พ่นจมูก", label: "พ่นจมูก", sides: ["2 ข้าง", "1 ข้าง"] },
  { key: "สูดพ่น", label: "สูดพ่น" },
  { key: "เหน็บทวาร", label: "เหน็บทวาร" },
];
export const DOSE_UNITS = ["เม็ด", "ช้อนชา", "ช้อนโต๊ะ", "ซีซี", "หยด", "ที", "ซอง"];

/** "หยอดตาขวา" → { method: "หยอดตา", side: "ขวา" } · ไม่รู้จัก = รับประทาน */
export function splitMethod(text: string | null | undefined): { method: string; side: string } {
  const t = (text ?? "").trim();
  if (!t) return { method: "รับประทาน", side: "" };
  const m = [...METHODS].sort((a, b) => b.key.length - a.key.length).find((x) => t.startsWith(x.key));
  if (!m) return { method: "รับประทาน", side: "" };
  return { method: m.key, side: t.slice(m.key.length).trim() };
}
export const joinMethod = (method: string, side: string) => {
  const m = METHODS.find((x) => x.key === method);
  if (!m?.sides) return method;
  const s = side || m.sides[0];
  return m.key === "พ่นจมูก" ? `${m.key} ${s}` : `${m.key}${s}`;
};
export const isOral = (method: string | null | undefined) => !method || splitMethod(method).method === "รับประทาน";

/** วิธีใช้ 1 ยา */
export interface Plan { dose: string; method: string; meal: Meal; times: string[]; prn: boolean; altDay: boolean; note: string }
export const emptyPlan = (unit?: string | null): Plan => ({ dose: defaultDose(unit), method: "รับประทาน", meal: "after", times: [], prn: false, altDay: false, note: "" });

/** ขนาดยาที่เป็นตัวเลขต้นข้อความ: "1 เม็ด" → 1 · "1/2 เม็ด" "ครึ่ง เม็ด" → 0.5 · "1 ครึ่ง" → 1.5 · อ่านไม่ได้ = null */
export function doseAmount(dose: string | null | undefined): number | null {
  const t = (dose ?? "").trim();
  if (/^ครึ่ง/.test(t)) return 0.5;
  if (/^1\s*ครึ่ง/.test(t)) return 1.5;
  const frac = t.match(/^(\d+)\s*\/\s*(\d+)/);
  if (frac) { const v = Number(frac[1]) / Number(frac[2]); return Number.isFinite(v) && v > 0 ? v : null; }
  const n = t.match(/^\d+(\.\d+)?/);
  const v = n ? Number(n[0]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** หน่วยที่นับเป็นเม็ด (ใช้ตั้งค่าเริ่มต้น "1 เม็ด" และคำนวณจำนวนวัน) */
const COUNT_UNITS = /^(TAB|TABS|CAP|CAPS|TABLET|CAPSULE|เม็ด|แคปซูล)$/i;
export const isCountUnit = (unit: string | null | undefined) => COUNT_UNITS.test((unit ?? "").trim());
export const defaultDose = (unit: string | null | undefined) => (isCountUnit(unit) ? "1 เม็ด" : "");

/**
 * จำนวนวันจากจำนวนที่จ่าย: จำนวน ÷ (ขนาดต่อครั้ง × ครั้งต่อวัน) ปัดขึ้น · วันเว้นวัน = ช่วงวันยาวขึ้นเกือบเท่าตัว
 * ใช้ได้เฉพาะยาเม็ดที่ขนาดยาอ่านเป็นตัวเลขได้และไม่ใช่ยาใช้เมื่อมีอาการ · ไม่งั้นคืน null (ให้เจ้าหน้าที่กรอกเอง)
 */
export function autoDays(qty: number | null | undefined, unit: string | null | undefined, dose: string | null | undefined, timesPerDay: number, opts: { prn?: boolean; altDay?: boolean } = {}): number | null {
  const per = doseAmount(dose);
  if (opts.prn || !qty || qty <= 0 || !per || timesPerDay <= 0 || !isCountUnit(unit) || !/เม็ด/.test(dose ?? "")) return null;
  const doseDays = Math.max(1, Math.ceil(qty / (per * timesPerDay) - 1e-9));
  return opts.altDay ? doseDays * 2 - 1 : doseDays;
}

/** วันสุดท้าย = วันเริ่ม + จำนวนวัน − 1 · ไม่มีจำนวนวัน = ใช้ต่อเนื่อง (null) */
export const endDateOf = (start: string, days: number | null | undefined) => (days && days > 0 ? addDays(start, Math.round(days) - 1) : null);

/** ข้อความใต้ฟอร์ม: "21 CAP ÷ วันละ 3 ครั้ง = 7 วัน · รับประทานถึง พ. 23 ธ.ค. 2569" */
export function daysNote(p: { qty: number | null; unit: string | null; dose: string; times: number; days: number | null; start: string; auto: boolean; altDay?: boolean; prn?: boolean }): string {
  const tail = "ยาที่ใช้ต่อเนื่อง ให้เว้นจำนวนวันว่างไว้";
  if (!p.days) return p.prn ? "ใช้เมื่อมีอาการ ไม่มีเวลาเตือน · ใส่จำนวนวันถ้าต้องการให้หมดอายุในสมุด" : `ใช้ต่อเนื่อง ไม่มีวันสิ้นสุด · ${tail}`;
  const end = thDateWeekday(endDateOf(p.start, p.days)!);
  if (p.auto && p.qty) {
    const per = doseAmount(p.dose) ?? 1;
    const perText = `${per === 1 ? "" : `ครั้งละ ${per} × `}วันละ ${p.times} ครั้ง${p.altDay ? " วันเว้นวัน" : ""}`;
    return `${fmtQty(p.qty)} ${p.unit ?? ""} ÷ ${perText} = ${p.days} วัน · ใช้ถึง ${end} · ${tail}`.replace(/\s+/g, " ");
  }
  return `ใช้ ${p.days} วัน ถึง ${end} · ${tail}`;
}
const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** "1 เม็ด หลังอาหาร เช้า กลางวัน เย็น" · "หยอดตาขวา 1-2 หยด เช้า เย็น" · "1 เม็ด เมื่อมีอาการ" */
export function usageText(m: { dose: string | null; meal: Meal; times: string[]; method?: string | null; prn?: boolean | null; alt_day?: boolean | null; altDay?: boolean | null }): string {
  const names = [...m.times].filter(isTime).sort().map((t) => TIME_PRESETS.find((p) => p.time === t)?.label ?? t);
  const oral = isOral(m.method);
  return [
    oral ? null : m.method?.trim(),
    m.dose?.trim(),
    oral ? (m.meal === "before" ? "ก่อนอาหาร" : m.meal === "after" ? "หลังอาหาร" : "") : "",
    m.prn ? "เมื่อมีอาการ" : names.join(" "),
    m.alt_day || m.altDay ? "วันเว้นวัน" : "",
  ].filter(Boolean).join(" ");
}

export interface MedPlanInput { dose?: unknown; meal?: unknown; times?: unknown; days?: unknown; prn?: unknown; method?: unknown; note?: unknown; altDay?: unknown }
/** ตรวจค่าที่เจ้าหน้าที่กรอก คืนข้อความผิดหรือ null */
export function checkPlan(p: MedPlanInput): string | null {
  const times = Array.isArray(p.times) ? p.times.filter(isTime) : [];
  if (!times.length && p.prn !== true) return "เลือกเวลาใช้ยาอย่างน้อย 1 เวลา หรือเลือก เมื่อมีอาการ";
  if (typeof p.dose === "string" && p.dose.length > 40) return "ขนาดยายาวเกินไป";
  if (typeof p.method === "string" && p.method.length > 40) return "วิธีใช้ยาวเกินไป";
  if (typeof p.note === "string" && p.note.length > 200) return "คำแนะนำยาวเกินไป (ไม่เกิน 200 ตัวอักษร)";
  if (p.meal !== undefined && p.meal !== null && p.meal !== "" && p.meal !== "before" && p.meal !== "after") return "การรับประทานไม่ถูกต้อง";
  if (p.days !== undefined && p.days !== null && p.days !== "") {
    const d = Number(p.days);
    if (!Number.isInteger(d) || d < 1 || d > 365) return "จำนวนวันต้องเป็น 1–365 หรือเว้นว่าง";
  }
  return null;
}

/** จำนวนครั้งต่อวัน → เวลา (เหมือนเทเลเมด: 1 เช้า · 2 เช้า-เย็น · 3 เช้า-กลางวัน-เย็น · 4 + ก่อนนอน) */
const BY_COUNT: Record<number, string[]> = { 1: ["08:00"], 2: ["08:00", "18:00"], 3: ["08:00", "12:00", "18:00"], 4: ["08:00", "12:00", "18:00", "21:00"] };
const timesOf = (n: number, bedtime = false) => (bedtime ? ["21:00"] : BY_COUNT[n] ?? []);

/**
 * รหัสวิธีใช้แบบเทเลเมด (Mode 2) → วิธีใช้ · อ่านไม่ออก = null
 * 13pt = 1 เม็ด วันละ 3 ครั้ง หลังอาหาร · 1/2 1a = ครึ่งเม็ด ก่อนอาหารเช้า · 11h = 1 เม็ด ก่อนนอน · 11pad = วันเว้นวัน · 23ps = 2 ช้อนชา
 * edb4 / edr2 / edl2hs = หยอดตา · edeq2 = หยอดตาทุก 2 ชม. · ea[rbl]n = หยอดหู · ep[rbl]n = ป้ายตา · apn = ทา · apmn = ป้ายแผลในปาก
 * ns22 = พ่นจมูก 2 ข้าง วันละ 2 · mdi2x2 = สูดพ่น 2 ที วันละ 2 · troche = อม · drp = จิบ · rect = เหน็บ · 1prn = เมื่อมีอาการ
 */
export function decodeUsageCode(raw: string, unit?: string | null): Plan | null {
  const lc = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!lc) return null;
  const base = (p: Partial<Plan>): Plan => ({ dose: "", method: "รับประทาน", meal: null, times: [], prn: false, altDay: false, note: "", ...p });
  const SIDE: Record<string, string> = { r: "ขวา", l: "ซ้าย", b: "ทั้ง 2 ข้าง", q: "ข้างที่เป็น", "": "ข้างที่เป็น" };
  if (lc === "troche") return base({ dose: "1 เม็ด", method: "อม", prn: true, note: "อมเวลามีอาการเจ็บคอ ทุก 6 ชั่วโมง" });
  if (lc === "drp") return base({ method: "จิบ", prn: true, note: "จิบเวลาไอ" });
  if (lc.startsWith("rect")) return base({ dose: "1 เม็ด", method: "เหน็บทวาร", prn: true, note: "ตามแพทย์สั่ง" });
  let m = lc.match(/^edeq(\d+)$/);
  if (m) return base({ dose: "1-2 หยด", method: "หยอดตาข้างที่เป็น", prn: true, note: `หยอดทุก ${m[1]} ชั่วโมง` });
  m = lc.match(/^ed([rblq]?)(\d)(hs|h)?$/);
  if (m) return base({ dose: "1-2 หยด", method: `หยอดตา${SIDE[m[1]]}`, times: timesOf(Number(m[2]), !!m[3]) });
  m = lc.match(/^ea([rbl]?)(\d)$/);
  if (m) return base({ dose: "1-2 หยด", method: `หยอดหู${SIDE[m[1]]}`, times: timesOf(Number(m[2])) });
  m = lc.match(/^ep([rbl]?)(\d)$/);
  if (m) return base({ method: `ป้ายตา${SIDE[m[1]]}`, times: timesOf(Number(m[2])) });
  m = lc.match(/^apm(\d)$/);
  if (m) return base({ method: "ป้ายแผลในปาก", times: timesOf(Number(m[1])) });
  m = lc.match(/^ap(\d)$/);
  if (m) return base({ method: "ทาบางๆ เฉพาะที่", times: timesOf(Number(m[1])) });
  m = lc.match(/^ns([12])(\d)$/);
  if (m) return base({ method: `พ่นจมูก ${m[1] === "1" ? "1 ข้าง" : "2 ข้าง"}`, times: timesOf(Number(m[2])) });
  m = lc.match(/^mdi(\d)x(\d)$/);
  if (m) return base({ dose: `${m[1]} ที`, method: "สูดพ่น", times: timesOf(Number(m[2])) });
  m = lc.match(/^([\d.]+|\d\/\d)(prn|prs)$/);
  if (m) {
    const q = m[1].includes("/") ? 0.5 : Number(m[1]);
    const u = m[2] === "prs" || !isCountUnit(unit) ? "ช้อนชา" : "เม็ด";
    return base({ dose: `${q === 0.5 ? "ครึ่ง" : q} ${u}`, prn: true });
  }
  m = lc.match(/^([\d.]+|\d\/\d)(\d)(hs|h|a|p)?(ad)?(hs|h|a|p)?(t|s|j|z)?$/);
  if (m) {
    const q = m[1].includes("/") ? 0.5 : Number(m[1]);
    if (!Number.isFinite(q) || q <= 0) return null;
    const n = Number(m[2]);
    const timing = m[3] || m[5];
    const unitText: Record<string, string> = { t: "เม็ด", s: "ช้อนชา", j: "ช้อนโต๊ะ", z: "ซีซี" };
    const u = unitText[m[6] ?? ""] ?? "เม็ด";
    const bed = timing === "h" || timing === "hs";
    const qText = q === 0.5 ? "ครึ่ง" : q === 1.5 ? "1 ครึ่ง" : String(q);
    return base({ dose: `${qText} ${u}`, meal: timing === "a" ? "before" : timing === "p" ? "after" : null, times: timesOf(n, bed), altDay: !!m[4] });
  }
  return null;
}

/**
 * ค่าตั้งต้นจากวิธีใช้ใน iService (ข้อความไทย) · ตอนนี้ iService ส่งมาแค่ชื่อ จำนวน หน่วย จึงมักว่าง
 * "รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง หลังอาหาร เช้า กลางวัน เย็น" → 1 เม็ด · หลังอาหาร · 08:00 12:00 18:00
 */
export function guessPlan(usage: string | null | undefined, unit: string | null | undefined): Plan {
  const u = (usage ?? "").replace(/\s+/g, " ");
  const n = u.match(/ครั้งละ\s*(\d+(?:\.\d+)?|\d+\s*\/\s*\d+|ครึ่ง)\s*(เม็ด|แคปซูล|ซีซี|มล\.?|ช้อนชา|ช้อนโต๊ะ)?/);
  const amount = n ? (n[1] === "ครึ่ง" ? "1/2" : n[1].replace(/\s+/g, "")) : null;
  const dose = amount ? `${amount} ${n![2] === "แคปซูล" ? "เม็ด" : n![2] ?? (isCountUnit(unit) ? "เม็ด" : "")}`.trim() : defaultDose(unit);
  const meal: Meal = /ก่อนอาหาร/.test(u) ? "before" : /หลังอาหาร/.test(u) ? "after" : usage ? null : "after";
  const prn = /เมื่อมีอาการ|เวลามีอาการ|เวลาปวด|เวลามีไข้|prn/i.test(u);
  const named = [
    { re: /เช้า/, t: "08:00" }, { re: /กลางวัน|เที่ยง/, t: "12:00" }, { re: /เย็น/, t: "18:00" }, { re: /ก่อนนอน/, t: "21:00" },
  ].filter((x) => x.re.test(u)).map((x) => x.t);
  const per = u.match(/วันละ\s*(\d)\s*ครั้ง/)?.[1] ?? (/วันละครั้ง/.test(u) ? "1" : null);
  const times = named.length ? named : per ? BY_COUNT[Number(per)] ?? [] : [];
  return { dose, method: "รับประทาน", meal, times: prn ? [] : times, prn, altDay: /วันเว้นวัน/.test(u), note: "" };
}

/**
 * วิธีใช้ที่หมอสั่งใน EHP CiS → Plan
 * "#รับประทาน ครั้งละ 1 เม็ด วันละ 3 เวลา หลังอาหาร เช้า-กลางวัน-เย็น" → รับประทาน · 1 เม็ด · หลังอาหาร · 08:00 12:00 18:00
 * วิธีใช้อื่น (หยอดตา ทา พ่น) ตามคำในข้อความ · อ่านเวลาไม่ออก = เก็บข้อความเดิมไว้ในหมายเหตุ ไม่เดา
 */
export function rxPlan(text: string, unit: string | null | undefined): Plan {
  // " · " = คำแนะนำต่อท้ายจากใบสั่งยาเทเลเมด (EHP ไม่ใช้เครื่องหมายนี้)
  const [main, ...advice] = text.split(" · ");
  const t = main.replace(/^#\s*/, "").replace(/\s+/g, " ").replace(/วันละ\s*(\d)\s*เวลา/g, "วันละ $1 ครั้ง").trim();
  const base = guessPlan(t, unit);
  // "รับประทาน" มีคำว่า "ทา" อยู่ข้างใน: ดูรับประทานก่อน · ทา ต้องขึ้นต้นคำ
  const has = (k: string) => (k === "ทาบางๆ เฉพาะที่" ? /(^|\s)ทา/.test(t) : t.includes(k));
  const m = /รับประทาน|กิน/.test(t) ? METHODS[0] : [...METHODS].sort((a, b) => b.key.length - a.key.length).find((x) => has(x.key));
  const method = m ? (m.sides ? joinMethod(m.key, m.sides.find((s) => t.includes(s)) ?? m.sides[0]) : m.key) : "รับประทาน";
  const oral = !m || m.oral === true;
  // ขนาดยาตามที่หมอเขียน: "1-2 เม็ด" "1 หยด" "2 ช้อนชา" · ไม่มี "ครั้งละ" (เช่น ทา) = ว่าง
  const d = t.match(/ครั้งละ\s*(\d+(?:\.\d+)?(?:\s*[-/]\s*\d+(?:\.\d+)?)?|ครึ่ง)\s*([ก-๙A-Za-z.]+)?/);
  const dose = d ? `${d[1] === "ครึ่ง" ? "1/2" : d[1].replace(/\s+/g, "")} ${d[2] === "แคปซูล" ? "เม็ด" : d[2] ?? ""}`.trim() : oral ? base.dose : "";
  const known = base.times.length > 0 || base.prn;
  // ใช้เมื่อมีอาการ: เก็บเงื่อนไขที่หมอเขียน เช่น "เมื่อมีอาการปวด ทุก 4-6 ชั่วโมง"
  const prnNote = base.prn ? (t.match(/(เมื่อ|เวลา)มี.*$/)?.[0] ?? "") : "";
  return { ...base, dose, method, meal: oral ? base.meal : null, note: [known ? prnNote : t, ...advice.map((s) => s.trim())].filter(Boolean).join(" · ").slice(0, 200) };
}

/** วิธีใช้ที่จำไว้ (jsonb) → Plan · ค่าเสียใช้ไม่ได้ = null */
export function normalizePlan(v: unknown): Plan | null {
  const o = (v && typeof v === "object" ? v : null) as Record<string, unknown> | null;
  if (!o) return null;
  const times = Array.isArray(o.times) ? [...new Set(o.times.filter(isTime))].sort() : [];
  const prn = o.prn === true;
  if (!times.length && !prn) return null;
  const str = (x: unknown, n: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, n) : "");
  return { dose: str(o.dose, 40), method: str(o.method, 40) || "รับประทาน", meal: o.meal === "before" || o.meal === "after" ? o.meal : null, times, prn, altDay: o.altDay === true, note: str(o.note, 200) };
}

// ---------------------------------------------------------------------------
// การรับประทานยาครบ (นับเฉพาะมื้อที่ถึงเวลาแล้ว)
// ---------------------------------------------------------------------------
export interface Adherence { expected: number; taken: number; missed: number; pct: number | null; lastMissed: { day: string; slot: string } | null }
export interface DayLog { med_id: string; day: string; slot: string }
export function adherence(meds: MedLite[], logs: DayLog[], today: string, clock: string, days = 7): Adherence {
  const taken = new Set(logs.map((l) => `${l.med_id}|${l.slot}|${l.day}`));
  let expected = 0, got = 0;
  let lastMissed: Adherence["lastMissed"] = null;
  for (let i = days - 1; i >= 0; i--) {
    const day = addDays(today, -i);
    for (const m of meds) {
      if (!medDueOn(m, day)) continue;
      for (const t of [...new Set(m.times)].filter(isTime).sort()) {
        if (day === today && t > clock) continue;
        expected++;
        if (taken.has(`${m.id}|${t}|${day}`)) got++;
        else if (!lastMissed || `${day} ${t}` > `${lastMissed.day} ${lastMissed.slot}`) lastMissed = { day, slot: t };
      }
    }
  }
  return { expected, taken: got, missed: expected - got, pct: expected ? Math.round((got / expected) * 100) : null, lastMissed };
}

// ---------------------------------------------------------------------------
// หน้ารายการ
// ---------------------------------------------------------------------------
export type HbStaffTab = "wait" | "vaccine" | "refill" | "users" | "all";
export const HB_STAFF_TABS: { key: HbStaffTab; label: string }[] = [
  { key: "wait", label: "รอบันทึกยา" }, { key: "vaccine", label: "รอบันทึกวัคซีน" }, { key: "refill", label: "ยาใกล้หมด" }, { key: "users", label: "คนที่ใช้สมุด" }, { key: "all", label: "คนไข้ทั้งหมด" },
];
/** ลิงก์เก่า tab=self (แท็บบันทึกเองที่ตัดออก) → คนที่ใช้สมุด */
export const parseHbTab = (v: unknown): HbStaffTab => (v === "self" ? "users" : HB_STAFF_TABS.some((t) => t.key === v) ? (v as HbStaffTab) : "wait");
export const HB_PAGE_SIZE = 12;
/** เรียงแท็บคนไข้ทั้งหมด: ใช้สมุดล่าสุด (ค่าเริ่มต้น) · ชื่อ · HN · ผูก LINE */
export type HbSort = "active" | "name" | "hn" | "linked" | "date" | "status" | "used" | "end";
export const HB_SORT_DEFAULT_DIR: Record<HbSort, "asc" | "desc"> = { active: "desc", name: "asc", hn: "asc", linked: "desc", date: "desc", status: "asc", used: "desc", end: "asc" };
/** การเรียงที่แต่ละแท็บรับ · ตัวแรกคือค่าเริ่มต้น (รอบันทึก: วันล่าสุดก่อน · คนที่ใช้สมุด: ใช้ล่าสุดก่อน) */
export const HB_TAB_SORTS: Record<HbStaffTab, HbSort[]> = {
  wait: ["date", "name", "status"], vaccine: ["date", "name", "status"], refill: ["end", "name"], users: ["used", "name"], all: ["active", "name", "hn", "linked"],
};
export const parseHbSort = (v: unknown, tab: HbStaffTab = "all"): HbSort => {
  const ok = HB_TAB_SORTS[tab];
  return ok.includes(v as HbSort) ? (v as HbSort) : ok[0] ?? "active";
};
/** รายการรอบันทึกยา/วัคซีนย้อนหลัง (วัน) */
export const HB_WAIT_DAYS = 30;
/** จำนวนแถวต่อหน้าที่หน้าเว็บขอ (ให้พอดีจอ) · นอกช่วง/ไม่ส่ง = 12 */
export const clampHbPageSize = (v: unknown) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(40, Math.max(5, n)) : HB_PAGE_SIZE;
};
/** แถวที่พอดีกล่อง: (ความสูงที่เหลือ − หัวตาราง) ÷ ความสูงแถว */
export const rowsThatFit = (space: number, headH: number, rowH: number) => clampHbPageSize(rowH > 0 ? Math.floor((space - headH) / rowH) : 0);

/** สถานะของ visit ในสมุด */
export type VisitReview = { status: "recorded" | "none"; count: number; printed?: number; relabel?: number; ehp?: number } | null;
/** รอบันทึก (ยังมียาที่ไม่มีวิธีใช้) → รอพิมพ์ฉลาก (ยาครบแล้ว) → พิมพ์แล้ว N ครั้ง */
export const reviewLabel = (r: VisitReview) => (!r ? "รอบันทึก" : r.status === "none" ? "ไม่มียาที่ต้องบันทึก" : r.ehp ? "EHP เปลี่ยน ตรวจสอบ" : r.relabel ? `รอพิมพ์ใหม่ ${r.relabel} ฉลาก` : r.printed ? `พิมพ์แล้ว ${r.printed} ครั้ง` : "รอพิมพ์ฉลาก");
export const reviewClass = (r: VisitReview) => (!r ? "wait" : r.status === "none" ? "" : r.ehp ? "bad" : r.printed && !r.relabel ? "ok" : "wait");
/** ลำดับในรายการ: รอบันทึก → รอพิมพ์ฉลาก → พิมพ์แล้ว/ไม่มียา */
export const reviewRank = (r: VisitReview) => (!r || r.ehp ? 0 : r.status === "recorded" && (!r.printed || r.relabel) ? 1 : 2);

/** visit ที่ยังรอบันทึกยาจะนับเป็น "รอ" แค่ช่วงนี้ (visit เก่ากว่านี้ก่อนเริ่มใช้สมุดไม่ค้างเป็นงาน) */
export const PENDING_DAYS = 7;

/**
 * visit ที่ไม่ต้องบันทึกยา: ยาทุกตัวใน visit หมดแล้ว
 * - ยาที่คำนวณได้ (ยาเม็ด + วิธีใช้ที่จำไว้): หมดเมื่อวัน visit + จำนวนวันจากจำนวนที่จ่าย ผ่านไปแล้ว
 * - ยาที่คำนวณไม่ได้ (ยาน้ำ ยาทา ใช้เมื่อมีอาการ ยังไม่มีวิธีใช้ที่จำไว้): ถือว่าหมดเมื่อ visit เก่ากว่า staleDays
 * finished = ทุกตัวคำนวณได้และหมดแล้ว · stale = มีตัวที่ใช้เกณฑ์อายุ visit · null = ยังต้องบันทึก
 */
export const DEFAULT_STALE_DAYS = 15;
export type VisitSkip = "finished" | "stale" | null;
export const normalizeStaleDays = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 365 ? n : DEFAULT_STALE_DAYS; };
export function visitSkip(visitDate: string, lines: { icode: string; qty: number | null; unit: string | null }[], presets: Record<string, Pick<Plan, "dose" | "times" | "prn" | "altDay">>, today: string, staleDays: number): VisitSkip {
  if (!lines.length) return null;
  const stale = visitDate < addDays(today, -staleDays);
  let byAge = false;
  for (const l of lines) {
    const p = presets[l.icode];
    const days = p ? autoDays(l.qty, l.unit, p.dose, p.times.length, { prn: p.prn, altDay: p.altDay }) : null;
    if (days != null) { if (addDays(visitDate, days) >= today) return null; }
    else { if (!stale) return null; byAge = true; }
  }
  return byAge ? "stale" : "finished";
}
export const skipLabel = (k: VisitSkip, staleDays: number) => (k === "finished" ? "ไม่ต้องบันทึก · ยาหมดแล้ว" : k === "stale" ? `ไม่ต้องบันทึก · เก่าเกิน ${staleDays} วัน` : "");

// ---------------------------------------------------------------------------
// ตั้งค่า: รหัสยาที่นับเป็นวัคซีน
// ---------------------------------------------------------------------------
export interface VaccineCode { icode: string; name: string }
export function normalizeVaccineCodes(v: unknown): VaccineCode[] {
  const out: VaccineCode[] = [];
  const seen = new Set<string>();
  for (const x of Array.isArray(v) ? v : []) {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const icode = String(o.icode ?? "").trim().slice(0, 20);
    const name = String(o.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!/^[\w-]+$/.test(icode) || !name || seen.has(icode)) continue;
    seen.add(icode);
    out.push({ icode, name });
  }
  return out.slice(0, 200);
}


/** รายการในใบสั่งยาเป็นวัคซีนไหม: รหัสในตั้งค่า หรือชื่อมีคำว่า VACCINE/วัคซีน */
// ชื่อที่ไม่มีคำว่า vaccine แต่เป็นวัคซีน: ท็อกซอยด์ (บาดทะยัก) และชื่อการค้า
export const VACCINE_NAME = /vaccin|วัคซีน|toxoid|verorab|speeda|rabipur|abhayrab|engerix|euvax|heberbiovac|havrix|avaxim|gardasil|cervarix|vaxigrip|fluarix|influvac|boostrix|adacel|qdenga|prevnar|pneumovax|vaxneuvance|shingrix|varivax|varilrix|priorix|imojev|typhim|menactra|nimenrix|arexvy|abrysvo/i;
/** ยาฉีดคุมกำเนิด: ขึ้นในสมุดวัคซีนด้วยชื่อที่ถูก (ไม่ใช่ "วัคซีน") · DEPO-MEDROL / DEPO-TESTOSTERONE ไม่ใช่ยาคุม */
export const CONTRACEPTIVE_NAME = /depo(?![\s-]*(?:medrol|testo))|medroxy|dmpa|cyclofem|mesigyna|noristerat|คุมกำเนิด/i;
/** ชื่อที่คนไข้เห็น: 1 เดือน (DEPO MONAT / CYCLOFEM 25 mg) · 3 เดือน (DMPA / DEPO-PROVERA 150 mg) · บอกไม่ได้ = ยาฉีดคุมกำเนิด */
export function contraceptiveLabel(text: string): string {
  if (/3\s*(?:เดือน|month)|\b150\s*mg|\b150\b|provera|dmpa/i.test(text)) return "ยาฉีดคุมกำเนิด 3 เดือน";
  if (/1\s*(?:เดือน|month)|\b25\s*mg|monat|cyclofem|mesigyna/i.test(text)) return "ยาฉีดคุมกำเนิด 1 เดือน";
  return "ยาฉีดคุมกำเนิด";
}
export const isContraceptive = (name: string) => CONTRACEPTIVE_NAME.test(name);
export const isVaccineLine = (icode: string, name: string, codes: VaccineCode[]) => codes.some((c) => c.icode === icode) || VACCINE_NAME.test(name) || isContraceptive(name);
/** ชื่อวัคซีนที่เติมให้: ชื่อในตั้งค่ารหัส (ถ้ามี) · ยาฉีดคุมกำเนิดใช้ชื่อที่คนไข้เข้าใจ · ไม่งั้นชื่อในใบสั่งยา */
export const vaccineNameFor = (icode: string, name: string, codes: VaccineCode[]) => codes.find((c) => c.icode === icode)?.name ?? (isContraceptive(name) ? contraceptiveLabel(name) : name);
/** กลุ่มวัคซีน: ชื่อยาต่างยี่ห้อ/ขนาด = วัคซีนเดียวกัน (นับเข็มต่อกัน) */
const VACCINE_GROUPS: [RegExp, string][] = [
  [/hepatitis\s*b|\bhbv?\b|engerix|euvax|heberbiovac|ตับอักเสบ\s*บี/i, "ตับอักเสบบี"], [/hepatitis\s*a|havrix|avaxim|ตับอักเสบ\s*เอ/i, "ตับอักเสบเอ"],
  [/rabies|verorab|speeda|rabipur|abhayrab|พิษสุนัขบ้า/i, "พิษสุนัขบ้า"], [/hpv|gardasil|cervarix|มะเร็งปากมดลูก/i, "HPV"], [/influenza|\bflu\b|vaxigrip|fluarix|influvac|ไข้หวัดใหญ่/i, "ไข้หวัดใหญ่"],
  [/tetanus|\btdap?\b|\bdt\b|boostrix|adacel|\btt\b|บาดทะยัก/i, "บาดทะยัก"], [/dengue|qdenga|ไข้เลือดออก/i, "ไข้เลือดออก"], [/pneumo|prevnar|pneumovax|vaxneuvance|ปอดอักเสบ/i, "ปอดอักเสบ"], [/zoster|shingrix|งูสวัด/i, "งูสวัด"],
  [/varicella|varivax|varilrix|อีสุกอีใส/i, "อีสุกอีใส"], [/\bmmr\b|measles|priorix/i, "หัด คางทูม หัดเยอรมัน"], [/japanese|\bje\b|imojev/i, "ไข้สมองอักเสบ (JE)"],
  [/typhoid|typhim/i, "ไทฟอยด์"], [/mening|menactra|nimenrix/i, "ไข้กาฬหลังแอ่น"], [/\brsv\b|arexvy|abrysvo/i, "RSV"], [/covid|comirnaty|spikevax/i, "โควิด-19"], [/rota/i, "โรต้า"],
];
export const vaccineGroupOf = (drugName: string, fallback: string) => (isContraceptive(drugName) ? contraceptiveLabel(drugName) : VACCINE_GROUPS.find(([re]) => re.test(drugName))?.[1] ?? fallback);

export interface VaxDose { name: string; givenOn: string; doseNo: number }
/** เข็มที่ของวันที่ฉีด: ไล่ตามวันที่ได้วัคซีนกลุ่มเดียวกันก่อนหน้า (สมุด + นัดชุดวัคซีน + ประวัติจ่ายยา) +1 · วันเดียวกันนับครั้งเดียว · เลขที่บันทึกไว้สูงกว่า (เช่น เคยฉีดที่อื่น) นับต่อจากเลขนั้น */
export function nextDoseNo(history: VaxDose[], name: string, on: string): number {
  const key = (n: string) => vaccineGroupOf(n, n).trim().toLowerCase();
  const k = key(name);
  if (!k) return 1;
  const days = new Map<string, number>();
  for (const h of history) if (h.givenOn < on && key(h.name) === k) days.set(h.givenOn, Math.max(days.get(h.givenOn) ?? 0, h.doseNo));
  return [...days].sort(([a], [b]) => a.localeCompare(b)).reduce((n, [, no]) => Math.max(n + 1, no), 0) + 1;
}

export type VaxReview = { status: "recorded" | "none"; count: number; auto?: boolean } | null;
export const vaxReviewLabel = (r: VaxReview) => (!r ? "รอบันทึกวัคซีน" : r.status === "none" && !r.count ? "ไม่บันทึกวัคซีน" : r.auto ? "มีในนัดวัคซีนแล้ว" : `บันทึกแล้ว ${r.count} เข็ม`);
export const vaxReviewClass = (r: VaxReview) => (!r ? "wait" : r.status === "none" && !r.count ? "" : "ok");
const vaxKey = (drugName: string, name: string) => vaccineGroupOf(drugName, name).trim().toLowerCase();
/** นัดชุดวัคซีนที่ฉีดแล้ว: วันที่ → กลุ่มวัคซีนที่ได้วันนั้น */
export function vaxGivenOn(rows: { name: string; givenOn: string }[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const r of rows) (out.get(r.givenOn) ?? out.set(r.givenOn, new Set()).get(r.givenOn)!).add(vaxKey(r.name, r.name));
  return out;
}
/**
 * งานวัคซีนของ visit: ปิดเมื่อทุกตัวลงสมุดแล้วหรือมีในนัดชุดวัคซีน (หรือเจ้าหน้าที่กดไม่ต้องบันทึก) · ค้างแม้ตัวเดียว = null (ยังรอบันทึก)
 * visit ที่มีวัคซีนตัวเดียว: มีนัดที่ฉีดแล้ววันนั้น = ตัวนั้น · หลายตัว: ต้องเป็นวัคซีนกลุ่มเดียวกับนัด
 */
export function vaxVisitState(lines: { icode: string; name: string; vaxName?: string }[], stored: VaxReview, recorded: Set<string>, given?: Set<string>): { review: VaxReview; inAppt: Set<string> } {
  const inAppt = new Set(lines.filter((l) => !recorded.has(l.icode) && !!given && (lines.length === 1 || given.has(vaxKey(l.name, l.vaxName ?? l.name)))).map((l) => l.icode));
  if (stored?.status === "none") return { review: stored, inAppt };
  if (!lines.length || lines.some((l) => !recorded.has(l.icode) && !inAppt.has(l.icode))) return { review: null, inAppt };
  const count = lines.filter((l) => recorded.has(l.icode)).length;
  return { review: count ? { status: "recorded", count } : { status: "recorded", count: lines.length, auto: true }, inAppt };
}

// ---------------------------------------------------------------------------
// ยาที่ต้องรับประทานจนหมด (ยาฆ่าเชื้อ ฯลฯ): คำแนะนำตั้งต้น · คนไข้แก้วิธีกินไม่ได้
// ---------------------------------------------------------------------------
export const COMPLETE_COURSE_NOTE = "รับประทานจนหมด";
export const DEFAULT_COMPLETE_COURSE = ["AMOXICILLIN", "AMOXY", "AUGMENTIN", "CEPHALEXIN", "CEFDINIR", "CEFUROXIME", "CEFIXIME", "AZITHROMYCIN", "CLARITHROMYCIN", "ROXITHROMYCIN", "ERYTHROMYCIN", "CIPROFLOXACIN", "NORFLOXACIN", "OFLOXACIN", "LEVOFLOXACIN", "DOXYCYCLINE", "TETRACYCLINE", "METRONIDAZOLE", "DICLOXACILLIN", "CLOXACILLIN", "CLINDAMYCIN", "NITROFURANTOIN", "CO-TRIMOXAZOLE", "BACTRIM", "FLUCONAZOLE", "ACYCLOVIR", "OSELTAMIVIR"];
export function normalizeCourseList(v: unknown): string[] {
  const out = new Set<string>();
  for (const x of Array.isArray(v) ? v : []) {
    const t = String(x ?? "").toUpperCase().replace(/\s+/g, " ").trim().slice(0, 40);
    if (t.length >= 3) out.add(t);
  }
  return [...out].slice(0, 200);
}
export const isCompleteCourse = (name: string, list: string[]) => { const n = name.toUpperCase(); return list.some((w) => n.includes(w)); };

/** วิธีกินจาก iService ที่อ่านได้ครบ (ขนาด + จำนวนครั้ง/เวลา หรือเมื่อมีอาการ) · อ่านไม่ครบ = null ไม่เดา */
export function confidentPlan(usage: string | null | undefined, unit: string | null | undefined): Plan | null {
  const u = (usage ?? "").trim();
  if (!u) return null;
  const code = decodeUsageCode(u, unit);
  if (code && (code.times.length || code.prn)) return code;
  if (!/ครั้งละ\s*(\d|ครึ่ง)/.test(u)) return null;
  const p = guessPlan(u, unit);
  return p.times.length || p.prn ? p : null;
}
