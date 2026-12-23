// แต้มสุขภาพ: กติกาล้วน (ไม่แตะฐานข้อมูล) · คิดแต้มจากข้อมูลที่คลินิกวัด/ตรวจ + การบันทึกที่ไม่ย้อนหลัง
// แต้มหมดอายุทุกสิ้นปี · ทุกเหตุการณ์มี ref เดียว (คิดซ้ำได้แต้มเท่าเดิม ไม่เพิ่ม)

export type RuleId =
  | "bp" | "a1c" | "a1cDrop" | "appt" | "appt6m" | "a1cTest" | "lipid" | "kidney" | "urine"
  | "eye" | "foot" | "checkup" | "vaccine" | "vaccineSet" | "logBp" | "logSugar";
/** แต้มที่ระบบคิดเอง · eye/foot เจ้าหน้าที่ติ๊ก · adjust/redeem เป็นแถวแยกที่ระบบไม่แตะ */
export const AUTO_RULES: RuleId[] = ["bp", "a1c", "a1cDrop", "appt", "appt6m", "a1cTest", "lipid", "kidney", "urine", "checkup", "vaccine", "vaccineSet", "logBp", "logSugar"];

export const RULE_TEXT: Record<RuleId, [string, string]> = {
  bp: ["ความดันที่คลินิกอยู่ในเกณฑ์", "เดือนละครั้ง"],
  a1c: ["ค่าน้ำตาลสะสม (HbA1c) อยู่ในเกณฑ์", "ทุก 3 เดือน"],
  a1cDrop: ["ค่าน้ำตาลสะสมลดลงจากครั้งก่อน", "ทุก 3 เดือน"],
  appt: ["มาตรงวันนัด", "เดือนละไม่เกิน 2 ครั้ง"],
  appt6m: ["มาครบทุกนัดใน 6 เดือน", "6 เดือนละครั้ง"],
  a1cTest: ["ตรวจค่าน้ำตาลสะสม", "ทุก 3 เดือน"],
  lipid: ["ตรวจไขมันในเลือด", "ปีละครั้ง"],
  kidney: ["ตรวจการทำงานของไต", "ปีละครั้ง"],
  urine: ["ตรวจโปรตีนในปัสสาวะ", "ปีละครั้ง"],
  eye: ["ตรวจตา", "ปีละครั้ง"],
  foot: ["ตรวจเท้า", "ปีละครั้ง"],
  checkup: ["ตรวจสุขภาพประจำปี", "ปีละครั้ง"],
  vaccine: ["ฉีดวัคซีนที่คลินิก", "เข็มละ"],
  vaccineSet: ["ฉีดวัคซีนครบชุด", "ต่อชุด"],
  logBp: ["บันทึกความดัน 3 วันขึ้นไป", "สัปดาห์ละครั้ง"],
  logSugar: ["บันทึกน้ำตาล 3 วันขึ้นไป", "สัปดาห์ละครั้ง"],
};
/** กลุ่มในหน้า "วิธีได้แต้ม" */
export const RULE_GROUPS: [string, RuleId[]][] = [
  ["คุมโรคได้ดี", ["bp", "a1c", "a1cDrop"]],
  ["มาตามนัด", ["appt", "appt6m"]],
  ["ตรวจตามรอบ", ["a1cTest", "lipid", "kidney", "urine", "eye", "foot", "checkup"]],
  ["วัคซีน", ["vaccine", "vaccineSet"]],
  ["บันทึกในสมุด", ["logBp", "logSugar"]],
];

export interface Reward { id: string; name: string; off: number; cost: number; active: boolean }
export interface PointsConfig {
  startOn: string;
  monthCap: number;
  visitsPerMonth: number;
  logDays: number;
  bpTarget: [number, number];
  bpTargetDm: [number, number];
  a1cTarget: number;
  a1cDrop: number;
  pts: Record<RuleId, number>;
  rewards: Reward[];
}

export const DEFAULT_POINTS: PointsConfig = {
  startOn: "2027-01-01",
  monthCap: 150,
  visitsPerMonth: 2,
  logDays: 3,
  bpTarget: [140, 90],
  bpTargetDm: [130, 80],
  a1cTarget: 7,
  a1cDrop: 0.5,
  pts: { bp: 30, a1c: 80, a1cDrop: 40, appt: 10, appt6m: 30, a1cTest: 10, lipid: 20, kidney: 20, urine: 20, eye: 20, foot: 20, checkup: 30, vaccine: 10, vaccineSet: 20, logBp: 3, logSugar: 3 },
  rewards: [
    { id: "flu", name: "วัคซีนไข้หวัดใหญ่", off: 20, cost: 60, active: true },
    { id: "lab1", name: "ตรวจแล็บ 1 รายการ", off: 20, cost: 60, active: true },
    { id: "ekg", name: "ตรวจคลื่นไฟฟ้าหัวใจ", off: 40, cost: 120, active: true },
    { id: "pcv20", name: "วัคซีนปอดอักเสบ", off: 60, cost: 180, active: true },
    { id: "qdenga", name: "วัคซีนไข้เลือดออก", off: 70, cost: 210, active: true },
    { id: "chkM", name: "ตรวจสุขภาพชุดใหญ่ชาย", off: 80, cost: 240, active: true },
    { id: "chkS", name: "ตรวจสุขภาพชุดเล็ก", off: 100, cost: 300, active: true },
    { id: "chkF", name: "ตรวจสุขภาพชุดใหญ่หญิง", off: 100, cost: 300, active: true },
    { id: "hpv", name: "วัคซีน HPV", off: 100, cost: 300, active: true },
  ],
};

const int = (v: unknown, min: number, max: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : d; };
const num = (v: unknown, min: number, max: number, d: number) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : d; };
const pair = (v: unknown, d: [number, number]): [number, number] => Array.isArray(v) && v.length === 2 ? [int(v[0], 80, 220, d[0]), int(v[1], 40, 140, d[1])] : d;
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** ค่าที่เก็บใน settings (health_book_points) → ค่าที่ใช้ได้เสมอ · ค่าแปลกกลับเป็นค่าตั้งต้น */
export function normalizePoints(v: unknown): PointsConfig {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const p = (o.pts && typeof o.pts === "object" ? o.pts : {}) as Record<string, unknown>;
  const pts = Object.fromEntries((Object.keys(DEFAULT_POINTS.pts) as RuleId[]).map((k) => [k, int(p[k], 0, 1000, DEFAULT_POINTS.pts[k])])) as Record<RuleId, number>;
  const rewards = Array.isArray(o.rewards)
    ? (o.rewards as Record<string, unknown>[]).flatMap((r, i) => {
      const name = typeof r?.name === "string" ? r.name.trim().slice(0, 60) : "";
      if (!name) return [];
      const id = typeof r.id === "string" && /^[a-z0-9-]{1,24}$/i.test(r.id) ? r.id : `r${i + 1}`;
      return [{ id, name, off: int(r.off, 1, 100000, 1), cost: int(r.cost, 1, 1000000, 1), active: r.active !== false }];
    }).slice(0, 40)
    : DEFAULT_POINTS.rewards;
  return {
    startOn: isDay(o.startOn) ? o.startOn : DEFAULT_POINTS.startOn,
    monthCap: int(o.monthCap, 0, 100000, DEFAULT_POINTS.monthCap),
    visitsPerMonth: int(o.visitsPerMonth, 0, 31, DEFAULT_POINTS.visitsPerMonth),
    logDays: int(o.logDays, 1, 7, DEFAULT_POINTS.logDays),
    bpTarget: pair(o.bpTarget, DEFAULT_POINTS.bpTarget),
    bpTargetDm: pair(o.bpTargetDm, DEFAULT_POINTS.bpTargetDm),
    a1cTarget: num(o.a1cTarget, 4, 14, DEFAULT_POINTS.a1cTarget),
    a1cDrop: num(o.a1cDrop, 0.1, 5, DEFAULT_POINTS.a1cDrop),
    pts,
    rewards: [...new Map(rewards.map((r) => [r.id, r])).values()],
  };
}

/** ตรวจค่าก่อนบันทึกในหน้าตั้งค่า · null = ใช้ได้ */
export function pointsConfigError(v: unknown): string | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (o.startOn !== undefined && !isDay(o.startOn)) return "วันเริ่มนับแต้มไม่ถูกต้อง";
  if (Array.isArray(o.rewards)) for (const r of o.rewards as Record<string, unknown>[]) {
    if (typeof r?.name !== "string" || !r.name.trim()) return "รางวัลต้องมีชื่อ";
    if (!(Number(r.off) >= 1) || !(Number(r.cost) >= 1)) return `รางวัล "${r.name}" ต้องมีส่วนลดและแต้มอย่างน้อย 1`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// วันที่
// ---------------------------------------------------------------------------
export const yearEnd = (day: string) => `${day.slice(0, 4)}-12-31`;
const month = (day: string) => day.slice(0, 7);
const quarter = (day: string) => `${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
const half = (day: string) => `${day.slice(0, 4)}-H${Number(day.slice(5, 7)) <= 6 ? 1 : 2}`;
const halfEnd = (h: string) => (h.endsWith("H1") ? `${h.slice(0, 4)}-06-30` : `${h.slice(0, 4)}-12-31`);
/** วันจันทร์ของสัปดาห์ */
export function weekStart(day: string) {
  const t = Date.parse(`${day}T12:00:00Z`);
  const wd = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - wd * 86400_000).toISOString().slice(0, 10);
}
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
/** วันที่แบบไทย 2 หลัก วว/ดด/ปป */
// วัน/เดือน/ปี "05/01/70" (แบบเดียวกับ date-format.dmy · ไฟล์นี้ไม่ import เพื่อให้ test โหลดตรงได้)
export const dmyTh = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${String((Number(d.slice(0, 4)) + 543) % 100).padStart(2, "0")}`;

// ---------------------------------------------------------------------------
// ข้อมูลเข้า → แต้ม
// ---------------------------------------------------------------------------
export interface PointsInput {
  today: string;
  flags: { dm: boolean; htn: boolean };
  /** ความดันที่วัดที่คลินิก (visit iService) */
  visits: { vn: string; date: string; sys: number | null; dia: number | null }[];
  /** ค่าแล็บของคนนี้ (ทุกปี ใช้หาค่าก่อนหน้า) */
  labs: { id: string; date: string; name: string; value: number | null }[];
  appts: { id: string; date: string; status: string; purpose: string }[];
  /** วัคซีนที่ฉีดที่คลินิก (ไม่รวมยาฉีดคุม) */
  vaccines: { name: string; date: string; doseNo: number; doseTotal: number | null; yearly: boolean }[];
  /** ค่าที่คนไข้บันทึกเอง: วันที่วัด + วันที่บันทึก (เวลาไทย) */
  selfVitals: { kind: "bp" | "sugar"; measuredOn: string; createdOn: string }[];
}
export interface Award { rule: RuleId; ref: string; pts: number; earnedOn: string; note: string | null }

export const LAB_KIND: [RuleId | "a1c", RegExp][] = [
  ["a1c", /hba1c|hb\s*a1c|a1c|glycated|glycosylated/i],
  ["lipid", /cholesterol|ldl|hdl|triglycer|\btg\b|lipid/i],
  ["kidney", /creatinine|\begfr\b|\bcr\b|\bbun\b/i],
  ["urine", /micro\s*albumin|urine\s*albumin|\bmalb\b|\bacr\b|\buacr\b/i],
];
export const labKind = (name: string) => LAB_KIND.find(([, re]) => re.test(name))?.[0] ?? null;
const inTarget = (sys: number, dia: number, t: [number, number]) => sys < t[0] && dia < t[1];
export const isCheckupPurpose = (p: string) => /ตรวจสุขภาพ|check\s*-?up/i.test(p);

/**
 * แต้มของปีนี้ (ตั้งแต่ max(วันเริ่ม, 1 ม.ค.) ถึงวันนี้) เรียงตามวัน · ยังไม่ใส่เพดาน (applyCap)
 * แต้มคุมโรค/แล็บเบาหวาน-ความดันได้เฉพาะคนที่ติ๊กโรค · มาตามนัด วัคซีน ตรวจสุขภาพ บันทึก ได้ทุกคน
 */
export function computeAwards(cfg: PointsConfig, x: PointsInput): Award[] {
  const y0 = `${x.today.slice(0, 4)}-01-01`;
  const from = cfg.startOn > y0 ? cfg.startOn : y0;
  const inYear = (d: string) => d >= from && d <= x.today;
  const out: Award[] = [];
  const chronic = x.flags.dm || x.flags.htn;
  const put = (rule: RuleId, ref: string, earnedOn: string, note: string | null = null) => {
    if (cfg.pts[rule] > 0 && !out.some((a) => a.ref === ref)) out.push({ rule, ref, pts: cfg.pts[rule], earnedOn, note });
  };

  // ความดันที่คลินิก: ครั้งแรกในเดือนที่อยู่ในเกณฑ์
  if (chronic) {
    const t = x.flags.dm ? cfg.bpTargetDm : cfg.bpTarget;
    for (const v of [...x.visits].sort((a, b) => a.date.localeCompare(b.date))) {
      if (!inYear(v.date) || v.sys == null || v.dia == null || !inTarget(v.sys, v.dia, t)) continue;
      put("bp", `bp:${month(v.date)}`, v.date, `${v.sys}/${v.dia}`);
    }
  }

  // แล็บ
  const labs = [...x.labs].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const a1c = labs.filter((l) => labKind(l.name) === "a1c" && l.value != null && l.value > 2 && l.value < 20);
  if (x.flags.dm) {
    for (const [i, l] of a1c.entries()) {
      if (!inYear(l.date)) continue;
      const v = l.value!;
      put("a1cTest", `a1cTest:${quarter(l.date)}`, l.date);
      if (v < cfg.a1cTarget) put("a1c", `a1c:${quarter(l.date)}`, l.date, `${v}%`);
      const prev = a1c.slice(0, i).reverse().find((p) => p.date < l.date && p.date >= addDays(l.date, -400));
      if (prev && prev.value! - v >= cfg.a1cDrop - 1e-9) put("a1cDrop", `a1cDrop:${quarter(l.date)}`, l.date, `${prev.value}% → ${v}%`);
    }
  }
  for (const l of labs) {
    if (!inYear(l.date)) continue;
    const k = labKind(l.name);
    if ((k === "lipid" || k === "kidney") && chronic) put(k, `${k}:${l.date.slice(0, 4)}`, l.date);
    if (k === "urine" && x.flags.dm) put("urine", `urine:${l.date.slice(0, 4)}`, l.date);
  }

  // นัด: มาตามนัด (ไม่เกิน N ครั้ง/เดือน) · ตรวจสุขภาพประจำปี · มาครบทุกนัดในครึ่งปี
  const appts = [...x.appts].filter((a) => a.status !== "cancelled").sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const perMonth = new Map<string, number>();
  for (const a of appts) {
    if (!inYear(a.date) || a.status !== "attended") continue;
    const m = month(a.date), n = perMonth.get(m) ?? 0;
    if (n < cfg.visitsPerMonth) { perMonth.set(m, n + 1); put("appt", `appt:${a.id}`, a.date); }
    if (isCheckupPurpose(a.purpose)) put("checkup", `checkup:${a.date.slice(0, 4)}`, a.date);
  }
  const halves = new Map<string, typeof appts>();
  for (const a of appts) (halves.get(half(a.date)) ?? halves.set(half(a.date), []).get(half(a.date))!).push(a);
  for (const [h, list] of halves) {
    const end = halfEnd(h);
    if (end > x.today || end < from) continue;
    if (list.length >= 2 && list.every((a) => a.status === "attended")) put("appt6m", `appt6m:${h}`, end);
  }

  // วัคซีน: เข็มละ (ที่ฉีดปีละครั้ง นับปีละเข็ม) · ครบชุด
  const vax = [...x.vaccines].sort((a, b) => a.date.localeCompare(b.date));
  for (const v of vax) {
    if (!inYear(v.date)) continue;
    put("vaccine", v.yearly ? `vaccine:${v.name}:${v.date.slice(0, 4)}` : `vaccine:${v.name}:${v.date}`, v.date, v.name);
  }
  const byName = new Map<string, typeof vax>();
  for (const v of vax) (byName.get(v.name) ?? byName.set(v.name, []).get(v.name)!).push(v);
  for (const [name, list] of byName) {
    const total = Math.max(0, ...list.map((v) => v.doseTotal ?? 0));
    if (total < 2 || list.length < total) continue;
    const last = list[total - 1];
    if (inYear(last.date)) put("vaccineSet", `vaccineSet:${name}:${list[0].date}`, last.date, name);
  }

  // บันทึกเอง: วันที่บันทึกตรงกับวันที่วัด (ไม่ย้อนหลัง) ครบ N วันในสัปดาห์
  for (const kind of ["bp", "sugar"] as const) {
    const days = new Map<string, Set<string>>();
    for (const s of x.selfVitals) {
      if (s.kind !== kind || s.measuredOn !== s.createdOn || !inYear(s.measuredOn)) continue;
      const w = weekStart(s.measuredOn);
      (days.get(w) ?? days.set(w, new Set()).get(w)!).add(s.measuredOn);
    }
    const rule: RuleId = kind === "bp" ? "logBp" : "logSugar";
    for (const [w, set] of days) {
      if (set.size < cfg.logDays) continue;
      put(rule, `${rule}:${w}`, [...set].sort()[cfg.logDays - 1], `${set.size} วัน`);
    }
  }

  return out.sort((a, b) => a.earnedOn.localeCompare(b.earnedOn) || AUTO_RULES.indexOf(a.rule) - AUTO_RULES.indexOf(b.rule) || a.ref.localeCompare(b.ref));
}

/** เพดานรายเดือน ตามลำดับวัน · เกินเพดานได้เท่าที่เหลือ · แต้มที่เจ้าหน้าที่ให้ (ตรวจตา/เท้า) นับรวมในเพดานก่อน */
export function applyCap(cfg: PointsConfig, awards: Award[], manual: { earnedOn: string; pts: number }[]): Award[] {
  if (cfg.monthCap <= 0) return awards;
  const used = new Map<string, number>();
  for (const m of manual) used.set(month(m.earnedOn), (used.get(month(m.earnedOn)) ?? 0) + Math.max(0, m.pts));
  const out: Award[] = [];
  const left = new Map<string, number>();
  for (const a of awards) {
    const m = month(a.earnedOn);
    if (!left.has(m)) left.set(m, Math.max(0, cfg.monthCap - (used.get(m) ?? 0)));
    const pts = Math.min(a.pts, left.get(m)!);
    if (pts <= 0) continue;
    left.set(m, left.get(m)! - pts);
    out.push({ ...a, pts });
  }
  return out;
}

// ---------------------------------------------------------------------------
// ยอด รางวัล รหัส
// ---------------------------------------------------------------------------
/** รางวัลถัดไปที่แต้มยังไม่พอ (พอทุกอย่างแล้ว = แพงสุด) */
export function nextReward(rewards: Reward[], balance: number): Reward | null {
  const list = rewards.filter((r) => r.active).sort((a, b) => a.cost - b.cost);
  return list.find((r) => r.cost > balance) ?? list.at(-1) ?? null;
}
/** รหัสส่วนลดใช้ได้ 30 วัน แต่ไม่เกินสิ้นปี (แต้มหมดสิ้นปี) */
export const codeExpiry = (today: string) => { const d = addDays(today, 30); return d > yearEnd(today) ? yearEnd(today) : d; };
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** รหัส 6 ตัว ไม่มี 0/O/1/I ให้อ่านง่าย · แสดงเป็น HW XXXXXX */
export function makeCode(rand: () => number = Math.random) {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
  return s;
}
export const normalizeCode = (v: unknown) => (typeof v === "string" ? v.toUpperCase().replace(/^HW/, "").replace(/[^A-Z0-9]/g, "") : "");

/** ยาเบาหวาน / ความดัน (ใช้เสนอให้เจ้าหน้าที่ติ๊กโรค) */
export const DM_DRUG = /metformin|glipizide|gliclazide|glibenclamide|glimepiride|pioglitazone|sitagliptin|vildagliptin|linagliptin|empagliflozin|dapagliflozin|insulin|acarbose/i;
export const HTN_DRUG = /amlodipine|losartan|enalapril|lisinopril|ramipril|valsartan|telmisartan|irbesartan|candesartan|atenolol|metoprolol|bisoprolol|propranolol|carvedilol|hydrochlorothiazide|\bhctz\b|nifedipine|manidipine|felodipine|hydralazine|doxazosin|prazosin|spironolactone|furosemide|indapamide/i;
