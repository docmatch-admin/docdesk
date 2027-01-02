/** ข้อมูลตัวอย่างของหน้า /health?demo=1 (ใช้ตอนพัฒนาเท่านั้น ไม่มีใน production) */
import { usageText } from "@/lib/health-book-staff-rules";
import type { PointsData } from "./points";
import { parseRange, summarize, weekly, type ChartPoint } from "@/lib/vitals-chart";
import { DEFAULT_THRESHOLDS, bpLevel, daySlots, levelLabel, normalizeDrugName, sugarLevel, type LogLite, type MedLite } from "@/lib/health-book-rules";

const TZ = "Asia/Bangkok";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const clock = () => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const at = (d: string, t: string) => new Date(`${d}T${t}:00+07:00`).toISOString();

const T = today();
const bookReqs: { id: string; who: string; purpose: string; date: string; time: string }[] = [];
const people = [
  { subject: "hn:000005077", name: "สมใจ รักดี", sub: "ฉัน HN 5077", hn: "000005077", initial: "ส", self: true, relation: "self" },
  { subject: "hn:000005210", name: "ด.ช.ภูมิ รักดี", sub: "ครอบครัว HN 5210", hn: "000005210", initial: "ภ", self: false, relation: "other" },
  { subject: "p:00000000-0000-0000-0000-000000000001", name: "ด.ญ.ใบเตย รักดี", sub: "ลูก บันทึกเอง", hn: null, initial: "บ", self: false, relation: "child" },
];
let prefs = { activeSubject: people[0].subject, homeCards: [{ id: "meds", on: true }, { id: "lab", on: true }, { id: "appt", on: true }, { id: "bp", on: true }, { id: "sugar", on: true }, { id: "vaccine", on: true }], textSize: "large", theme: "system", reminders: true, lang: "th", layout: "classic" };
type M = MedLite & { source: "clinic" | "self"; remind: boolean; subject: string; method?: string | null; note?: string | null };
const meds: M[] = [
  { id: "m1", subject: people[0].subject, name: "METFORMIN 500 MG", dose: "1 เม็ด", times: ["08:00", "12:00", "18:00"], meal: "after", start_date: add(T, -30), end_date: null, active: true, source: "clinic", remind: true },
  { id: "m2", subject: people[0].subject, name: "AMLODIPINE 5 MG", dose: "1/2 เม็ด", times: ["12:00"], meal: "after", start_date: add(T, -30), end_date: null, active: true, source: "clinic", remind: true },
  { id: "m3", subject: people[0].subject, name: "วิตามินดี 1,000 IU", dose: "1 เม็ด", times: ["08:00"], meal: "after", start_date: add(T, -30), end_date: null, active: true, source: "self", remind: false },
  { id: "m4", subject: people[0].subject, name: "PARACETAMOL 500 MG", dose: "1 เม็ด", times: [], meal: null, start_date: add(T, -1), end_date: add(T, 5), active: true, source: "clinic", remind: false, prn: true, note: "ห่างกันอย่างน้อย 4–6 ชั่วโมง" },
  { id: "m5", subject: people[0].subject, name: "TOBRADEX EYE DROP", dose: "1-2 หยด", times: ["08:00", "12:00", "18:00", "21:00"], meal: null, start_date: add(T, -1), end_date: add(T, 6), active: true, source: "clinic", remind: true, method: "หยอดตาขวา", note: "เขย่าขวดก่อนใช้" },
];
const prnUses: Record<string, string[]> = { m4: ["07:10"] };
const logs: LogLite[] = [
  { med_id: "m1", slot: "08:00", taken_at: at(T, "08:06") }, { med_id: "m3", slot: "08:00", taken_at: at(T, "08:06") }, { med_id: "m1", slot: "12:00", taken_at: at(T, "12:04") },
];
type V = { id: string; subject: string; kind: "bp" | "sugar"; sys: number | null; dia: number | null; pulse: number | null; glucose: number | null; meal: "before" | "after" | null; measured_at: string; source: "self" | "clinic" };
const vitals: V[] = [];
[[132, 84], [138, 88], [129, 80], [141, 90], [127, 79], [130, 83], [128, 82]].forEach(([s, d], i) => vitals.push({ id: `b${i}`, subject: people[0].subject, kind: "bp", sys: s, dia: d, pulse: 76, glucose: null, meal: null, measured_at: at(add(T, i - 6), i === 6 ? "07:40" : "20:10"), source: "self" }));
[104, 118, 98, 126, 109, 115, 112].forEach((g, i) => vitals.push({ id: `sb${i}`, subject: people[0].subject, kind: "sugar", sys: null, dia: null, pulse: null, glucose: g, meal: "before", measured_at: at(add(T, i - 6), "07:35"), source: "self" }));
[142, 168, 151, 192, 158, 147, 165].forEach((g, i) => vitals.push({ id: `sa${i}`, subject: people[0].subject, kind: "sugar", sys: null, dia: null, pulse: null, glucose: g, meal: "after", measured_at: at(add(T, i - 7), "20:00"), source: "self" }));
// ย้อนหลัง 90 วัน เช้าและก่อนนอน (ไว้ดูกราฟ)
for (let d = 89; d >= 1; d--) {
  const w = Math.round(6 * Math.sin(d / 5) + 4 * Math.sin(d * 2.3)), base = 128 + Math.round(d / 9);
  if (d % 6 !== 0) vitals.push({ id: `mb${d}`, subject: people[0].subject, kind: "bp", sys: base + 8 + w, dia: 80 + Math.round(d / 15) + Math.round(w / 2), pulse: 74, glucose: null, meal: null, measured_at: at(add(T, -d), "06:50"), source: "self" });
  if (d > 6 && d % 3 !== 0) vitals.push({ id: `eb${d}`, subject: people[0].subject, kind: "bp", sys: base + w, dia: 79 + Math.round(w / 2), pulse: 72, glucose: null, meal: null, measured_at: at(add(T, -d), "20:20"), source: d % 20 === 1 ? "clinic" : "self" });
  if (d > 7) { vitals.push({ id: `gs${d}`, subject: people[0].subject, kind: "sugar", sys: null, dia: null, pulse: null, glucose: 112 + w * 2, meal: "before", measured_at: at(add(T, -d), "07:10"), source: "self" }); if (d % 2) vitals.push({ id: `ga${d}`, subject: people[0].subject, kind: "sugar", sys: null, dia: null, pulse: null, glucose: 158 + w * 3, meal: "after", measured_at: at(add(T, -d), "19:40"), source: "self" }); }
}
type Vx = { id: string; subject: string; name: string; doseNo: number; doseTotal: number | null; givenOn: string; nextDue: string | null; place: string | null; source: "clinic" | "self" };
const vax: Vx[] = [
  { id: "v1", subject: people[0].subject, name: "พิษสุนัขบ้า (ป้องกันล่วงหน้า)", doseNo: 1, doseTotal: 3, givenOn: add(T, -106), nextDue: add(T, -99), place: "แฮปปี้เวลล์ คลินิก", source: "clinic" },
  { id: "v2", subject: people[0].subject, name: "พิษสุนัขบ้า (ป้องกันล่วงหน้า)", doseNo: 2, doseTotal: 3, givenOn: add(T, -99), nextDue: add(T, 5), place: "แฮปปี้เวลล์ คลินิก", source: "clinic" },
  { id: "v3", subject: people[0].subject, name: "ไข้หวัดใหญ่", doseNo: 1, doseTotal: 2, givenOn: add(T, -32), nextDue: null, place: "แฮปปี้เวลล์ คลินิก", source: "clinic" },
  { id: "v4", subject: people[0].subject, name: "บาดทะยัก-คอตีบ", doseNo: 1, doseTotal: 1, givenOn: "2022-03-10", nextDue: null, place: "โรงพยาบาลใกล้บ้าน", source: "self" },
];

type Ap = { id: string; who: string; hn: string | null; purpose: string; date: string; time: string; instructions: string | null; status: "scheduled" | "confirmed" | "reschedule_requested"; request: { date: string; time: string } | null };
const appts: Ap[] = [
  { id: "ap1", who: "สมใจ รักดี", hn: "000005077", purpose: "ฟังผลเลือด", date: add(T, 9), time: "09:00–10:00", instructions: "งดอาหารและน้ำหวานหลังเที่ยงคืน ดื่มน้ำเปล่าได้", status: "scheduled", request: null },
  { id: "ap2", who: "ด.ช.ภูมิ รักดี", hn: "000005210", purpose: "วัคซีนพิษสุนัขบ้า เข็ม 3", date: add(T, 5), time: "13:00–14:00", instructions: null, status: "confirmed", request: null },
  { id: "ap3", who: "สมใจ รักดี", hn: "000005077", purpose: "ตรวจติดตามเบาหวาน", date: add(T, 30), time: "09:00–10:00", instructions: null, status: "reschedule_requested", request: { date: add(T, 33), time: "13:00–18:00" } },
].sort((a, b) => a.date.localeCompare(b.date)) as Ap[];
const view = (v: V) => {
  const level = v.kind === "bp" ? bpLevel(v.sys!, v.dia!, v.source) : sugarLevel(v.glucose!, v.meal);
  return { id: v.id, kind: v.kind, sys: v.sys, dia: v.dia, pulse: v.pulse, glucose: v.glucose, meal: v.meal, at: v.measured_at, source: v.source, level, label: levelLabel(v.kind, level), mine: true };
};
const medsOf = (sub: string) => meds.filter((m) => m.subject === sub && m.active);
// รูปยาที่ตั้งไว้แล้ว (ตัวอย่าง) · m5 ยังไม่ตั้ง
const FACES: Record<string, unknown> = { m1: { look: { shape: "round", c1: "white", c2: null } }, m2: { look: { shape: "round", c1: "yellow", c2: null } }, m3: { look: { shape: "capsule", c1: "red", c2: "orange" } } };
const slotsOf = (sub: string) => slotsRaw(sub).map((x) => ({ ...x, items: x.items.map((i) => ({ ...i, ...(FACES[i.medId] as object) })) }));
const slotsRaw = (sub: string) => daySlots(medsOf(sub), logs.filter((l) => medsOf(sub).some((m) => m.id === l.med_id)), today(), clock());
const thresholds = DEFAULT_THRESHOLDS;
const medsData = (sub: string) => ({ remindOn: true, subject: sub, today: today(), clock: clock(), slots: slotsOf(sub), meds: medsOf(sub).map((m) => ({ id: m.id, name: m.name, dose: m.dose, times: m.times, meal: m.meal, startDate: m.start_date, endDate: m.end_date, source: m.source, remind: m.remind, dueToday: !m.prn, method: m.method ?? null, note: m.note ?? null, prn: !!m.prn, altDay: !!m.alt_day, usage: usageText(m), how: usageText({ ...m, times: [] }), usedToday: prnUses[m.id] ?? [], course: m.name.startsWith("AMOXICILLIN"), changeAsked: false })), clinic: clinicOf(sub) });
// ยาจาก visit ที่ยังไม่อยู่ในสมุด (ตัวอย่าง)
const clinicAsked = new Set<string>();
const clinicOf = (sub: string) => (sub !== people[0].subject ? [] : [
  { vn: "DV1", icode: "AM", name: "AMOXICILLIN 500 MG", visitDate: add(T, -1), endDate: add(T, 5), usage: "รับประทานครั้งละ 1 เม็ด หลังอาหาร · 08:00 12:00 18:00", note: "รับประทานจนหมด", known: true, requested: false, course: true },
  { vn: "DV1", icode: "OM", name: "OMEPRAZOLE 20 MG", visitDate: add(T, -1), endDate: null, usage: null, note: null, known: false, requested: clinicAsked.has("OM"), course: false },
]);
const vitalsData = (sub: string, kind: "bp" | "sugar", raw: unknown = 7) => {
  const range = parseRange(raw), from = add(T, -(range === 90 ? 90 : range - 1));
  const all = vitals.filter((v) => v.subject === sub && v.kind === kind).sort((a, b) => a.measured_at.localeCompare(b.measured_at));
  const pts: ChartPoint[] = all.filter((v) => v.measured_at >= at(from, "00:00")).map((v) => ({ id: v.id, at: v.measured_at, sys: v.sys, dia: v.dia, glucose: v.glucose, meal: v.meal, source: v.source, n: 1 }));
  const doses = Object.fromEntries(Array.from({ length: range === 90 ? 0 : range }, (_, i) => [add(T, -i), { got: i === 0 ? 3 : i % 4 === 2 ? 7 : 9, all: 9 }]));
  return { subject: sub, kind, thresholds, today: T, range, points: range === 90 ? weekly(pts, T) : pts, summary: summarize(pts), doses, recent: [...all].reverse().slice(0, 20).map(view) };
};
const vaxData = (sub: string) => {
  const list = vax.filter((v) => v.subject === sub);
  const g = new Map<string, typeof list>();
  for (const v of list) (g.get(v.name) ?? g.set(v.name, []).get(v.name)!).push(v);
  const nx = list.find((v) => v.nextDue && v.nextDue >= today());
  return { subject: sub, today: today(), next: nx ? { name: nx.name.replace(/ \(.*\)/, ""), doseNo: nx.doseNo + 1, due: nx.nextDue! } : null, groups: [...g].map(([name, doses]) => ({ name, doses })) };
};

/** ข้อมูลจำลองสำหรับดูหน้าตา */
const DEMO_POINTS: PointsData = {
  eligible: true, started: true, startOn: "2026-01-01",
  how: [
    { group: "คุมโรคได้ดี", items: [{ what: "ความดันที่คลินิกอยู่ในเกณฑ์", when: "เดือนละครั้ง", pts: 30 }, { what: "ค่าน้ำตาลสะสม (HbA1c) อยู่ในเกณฑ์", when: "ทุก 3 เดือน", pts: 80 }] },
    { group: "มาตามนัด", items: [{ what: "มาตรงวันนัด", when: "เดือนละไม่เกิน 2 ครั้ง", pts: 10 }] },
  ],
  codes: [],
  balance: 240,
  expires: "2026-12-31",
  log: [
    { date: "2026-12-18", pts: 30, what: "ความดันที่คลินิกอยู่ในเกณฑ์", note: "128/78" },
    { date: "2026-12-18", pts: 10, what: "มาตรงวันนัด" },
    { date: "2026-12-14", pts: 3, what: "บันทึกความดัน 4 วันในสัปดาห์" },
    { date: "2026-12-02", pts: 80, what: "ค่าน้ำตาลสะสมอยู่ในเกณฑ์", note: "6.6%" },
    { date: "2026-12-02", pts: 10, what: "ตรวจค่าน้ำตาลสะสม" },
    { date: "2026-11-20", pts: -300, what: "แลกส่วนลดตรวจสุขภาพชุดเล็ก" },
    { date: "2026-11-18", pts: 30, what: "ความดันที่คลินิกอยู่ในเกณฑ์", note: "132/80" },
    { date: "2026-11-18", pts: 10, what: "ฉีดวัคซีนไข้หวัดใหญ่" },
  ],
  rewards: [
    { id: "flu", name: "วัคซีนไข้หวัดใหญ่", off: 20, cost: 60 },
    { id: "lab", name: "ตรวจแล็บ 1 รายการ", off: 20, cost: 60 },
    { id: "ekg", name: "ตรวจคลื่นไฟฟ้าหัวใจ", off: 40, cost: 120 },
    { id: "pcv", name: "วัคซีนปอดอักเสบ", off: 60, cost: 180 },
    { id: "chkM", name: "ตรวจสุขภาพชุดใหญ่ชาย", off: 80, cost: 240 },
    { id: "chkS", name: "ตรวจสุขภาพชุดเล็ก", off: 100, cost: 300 },
    { id: "chkF", name: "ตรวจสุขภาพชุดใหญ่หญิง", off: 100, cost: 300 },
  ],
};
const pts: PointsData = structuredClone(DEMO_POINTS);

export async function demoApi(action: string, b: Record<string, unknown>): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  const sub = (typeof b.subject === "string" ? b.subject : prefs.activeSubject) as string;
  switch (action) {
    case "home": {
      const active = people.find((p) => p.subject === sub) ?? people[0];
      const sl = slotsOf(active.subject);
      const last = (k: "bp" | "sugar") => { const r = vitals.filter((v) => v.subject === active.subject && v.kind === k).sort((a, c) => c.measured_at.localeCompare(a.measured_at))[0]; return r ? view(r) : null; };
      const vd = vaxData(active.subject);
      return { week: { bp: { values: vitals.filter((v) => v.subject === active.subject && v.kind === "bp").slice(-7).map((v) => v.sys!), band: [90, 135] as [number, number] }, sugar: { values: vitals.filter((v) => v.subject === active.subject && v.kind === "sugar").slice(-7).map((v) => v.glucose!), band: [70, 130] as [number, number] } }, refill: active.subject === people[0].subject ? { endDate: add(T, 4), daysLeft: 4, names: ["AMLODIPINE 5 MG", "METFORMIN 500 MG"] } : null, remindOn: true, people, prefs, active, isNew: false, today: today(), clock: clock(), slots: sl, takenCount: 0, doseCount: 0, hasMeds: medsOf(active.subject).length > 0, bp: last("bp"), sugar: last("sugar"), vaccine: vd.next, lab: active.hn ? { id: "lab1", date: add(T, -1), isNew: true, watch: 0 } : null, appt: active.subject === people[0].subject ? { date: add(T, 9), time: "09:00–10:00", purpose: "ฟังผลเลือด" } : null, points: active.hn ? { balance: pts.balance, expires: pts.expires, soon: today().slice(5, 7) === "12" } : null };
    }
    case "prefs": prefs = { ...prefs, ...Object.fromEntries(Object.entries(b).filter(([k]) => ["homeCards", "textSize", "theme", "reminders", "activeSubject", "lang", "layout"].includes(k))) } as typeof prefs; return prefs;
    case "meds": return medsData(sub);
    case "requestMed": if (b.icode) clinicAsked.add(String(b.icode)); return medsData(sub);
    case "dose": {
      const i = logs.findIndex((l) => l.med_id === b.medId && l.slot === b.slot);
      if (b.taken === false) { if (i >= 0) logs.splice(i, 1); } else if (i < 0) logs.push({ med_id: b.medId as string, slot: b.slot as string, taken_at: new Date().toISOString() });
      return medsData(meds.find((m) => m.id === b.medId)!.subject);
    }
    case "usePrn": { const k = String(b.medId); const u = (prnUses[k] ??= []); if (b.undo) u.pop(); else u.push(clock()); return medsData(sub); }
    case "updateMed": { const m = meds.find((x) => x.id === b.medId); if (m && typeof b.remind === "boolean") m.remind = b.remind; return { ok: true }; }
    case "addMed": meds.push({ id: `m${meds.length + 1}`, subject: sub, name: normalizeDrugName(String(b.name)), dose: (b.dose as string) || null, times: b.times as string[], meal: b.meal as "after", start_date: b.startDate as string, end_date: (b.endDate as string) || null, active: true, source: "self", remind: !!b.remind, prn: !!b.prn }); return { id: "x" };
    case "vitals": return vitalsData(sub, b.kind === "sugar" ? "sugar" : "bp", b.range);
    case "addVital": {
      const k = b.kind === "sugar" ? "sugar" : "bp";
      vitals.push({ id: `n${vitals.length}`, subject: sub, kind: k, sys: k === "bp" ? Number(b.sys) : null, dia: k === "bp" ? Number(b.dia) : null, pulse: b.pulse ? Number(b.pulse) : null, glucose: k === "sugar" ? Number(b.glucose) : null, meal: k === "sugar" ? (b.meal as "before") : null, measured_at: (b.at as string) ?? new Date().toISOString(), source: "self" });
      return vitalsData(sub, k, b.range);
    }
    case "vaccines": return vaxData(sub);
    case "addVaccine": vax.push({ id: `v${vax.length + 1}`, subject: sub, name: String(b.name), doseNo: Number(b.doseNo) || 1, doseTotal: (b.doseTotal as number) ?? null, givenOn: String(b.givenOn), nextDue: (b.nextDue as string) ?? null, place: (b.place as string) || null, source: "self" }); return vaxData(sub);
    case "history":
      if (b.before) return { subject: sub, kind: "all", items: [], nextBefore: null, appointment: null };
      return {
        subject: sub, kind: b.kind ?? "all", nextBefore: null, appointment: { date: add(T, 9), time: "09:00", purpose: "ฟังผลเลือด" },
        items: [
          { kind: "lab", id: "lab1", date: add(T, -1), title: "ผลตรวจเลือด", sub: "Bangkok Medical Lab", flag: null },
          { kind: "ekg", id: "ekg1", date: add(T, -5), title: "ผล EKG", sub: "ปกติ", flag: null },
          { kind: "ekg", id: "ekg2", date: add(T, -5), title: "ผล EKG", sub: "ควรพบแพทย์", flag: null },
          { kind: "lab", id: "lab2", date: add(T, -6), title: "ผลตรวจเลือด", sub: "ผลออกแล้ว กรุณามาพบแพทย์", flag: null },
          { kind: "visit", id: "691215094200", date: add(T, -2), title: "ตรวจรักษา", sub: "นพ.วิทยา ใจดี ยา 2 รายการ", flag: null },
          { kind: "vaccine", id: "v3", date: add(T, -32), title: "วัคซีนไข้หวัดใหญ่ เข็ม 1", sub: "แฮปปี้เวลล์ คลินิก", flag: null },
          { kind: "visit", id: "691102090000", date: add(T, -45), title: "ตรวจรักษา", sub: "พญ.สุดา ยา 3 รายการ", flag: null },
        ].filter((i) => b.kind === "all" || !b.kind || i.kind === b.kind || (b.kind === "lab" && i.kind === "ekg")),
      };
    case "visit": return { vn: b.vn, date: add(T, -2), time: "09:42", doctor: "นพ.วิทยา ใจดี", diagnosis: "คออักเสบ (Acute pharyngitis)", bp: "126/80", weight: 68.5, bmi: 24.1, temp: 36.5, drugs: [{ id: "d1", name: "AMOXICILLIN 500 MG", usage: "1 เม็ด วันละ 3 ครั้ง หลังอาหาร" }, { id: "d2", name: "PARACETAMOL 500 MG", usage: "1 เม็ด เวลาปวดหรือมีไข้" }], labs: [{ id: "lab1", date: add(T, -2) }], appointment: { date: add(T, 9), time: "09:00", purpose: "ฟังผลเลือด" } };
    case "lab": return b.id === "lab2" ? { id: b.id, orderDate: add(T, -7), resultDate: add(T, -6), lab: "Bangkok Medical Lab", values: [], held: true } : { id: b.id, orderDate: add(T, -2), resultDate: add(T, -1), lab: "Bangkok Medical Lab", values: [{ name: "น้ำตาล (FBS)", text: "118", unit: "mg/dL", ref: "70–100", level: "high", section: "CHEMISTRY", std: false, prev: [{ date: add(T, -120), text: "104" }] }, { name: "LDL Cholesterol", text: "162", unit: "mg/dL", ref: "< 130", level: "high", section: "CHEMISTRY", std: false, prev: [] }, { name: "Creatinine", text: "0.9", unit: "mg/dL", ref: "0.6–1.2", level: "ok", section: "CHEMISTRY", std: false, prev: [] }, { name: "VDRL", text: "Non Reactive", unit: "", ref: "Non Reactive", level: "ok", section: "IMMUNOLOGY", std: true, prev: [] }, { name: "HBsAg", text: "Negative", unit: "", ref: "Negative", level: "ok", section: "IMMUNOLOGY", std: true, prev: [] }, { name: "Anti-HBs", text: "< 2", unit: "mIU/mL", ref: "≥ 10", level: "abn", section: "IMMUNOLOGY", std: true, prev: [] }],
      ...({ advice: [
        { tone: "vaccine", text: "ยังไม่มีภูมิคุ้มกันไวรัสตับอักเสบบี แนะนำฉีดวัคซีน 3 เข็ม", en: "No immunity to hepatitis B yet. A 3-dose vaccine is recommended.", vaccine: "hbv" },
        { tone: "doctor", text: "น้ำตาล (FBS), LDL Cholesterol อยู่นอกเกณฑ์ ควรพบแพทย์เพื่อปรับการดูแล", en: "น้ำตาล (FBS), LDL Cholesterol out of range. Please see the doctor about your care." },
        { tone: "good", text: "ไม่พบเชื้อซิฟิลิส", en: "No syphilis found." },
      ] }) };
    case "ekg": return { id: b.id, date: add(T, -5), reading: b.id === "ekg2" ? "see_doctor" : "normal", note: b.id === "ekg2" ? "มาพบแพทย์ภายใน 1 สัปดาห์" : null };
    case "labAdvice": return { ok: true };
    case "points": return { ...pts, expires: `${today().slice(0, 4)}-12-31`, eligible: !!people.find((p) => p.subject === sub)?.hn };
    case "redeem": {
      const r = pts.rewards.find((x) => x.id === b.rewardId);
      if (!r || pts.balance < r.cost) throw new Error("แต้มไม่พอ");
      const c = { code: "HW4K7Q".slice(0, 2) + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[01OI]/g, "7"), name: r.name, off: r.off, cost: r.cost, expires: add(T, 30) };
      pts.balance -= r.cost; pts.log.unshift({ date: today(), pts: -r.cost, what: `แลกส่วนลด${r.name}` }); pts.codes = [c, ...(pts.codes ?? [])];
      return c;
    }
    case "redeemCancel": {
      const c = (pts.codes ?? []).find((x) => x.code === b.code);
      if (c) { pts.balance += c.cost; pts.codes = (pts.codes ?? []).filter((x) => x !== c); pts.log = pts.log.filter((l) => l.what !== `แลกส่วนลด${c.name}` || l.pts !== -c.cost); }
      return { ok: true };
    }
    case "appts": return { today: today(), multi: true, appointments: appts, requests: bookReqs };
    case "apptConfirm": { const a = appts.find((x) => x.id === b.id); if (a) a.status = "confirmed"; return { today: today(), multi: true, appointments: appts }; }
    case "apptOptions": return { appointmentId: b.id, days: [1, 2, 3, 5, 6, 7, 8, 10, 12].map((n) => ({ date: add(T, n), slots: [{ id: "morning", label: "ช่วงเช้า", start: "08:00", end: "12:00" }, { id: "afternoon", label: "ช่วงบ่าย", start: "13:00", end: "18:00" }] })) };
    case "apptReschedule": { const a = appts.find((x) => x.id === b.id); if (a) { a.status = "reschedule_requested"; a.request = b.call ? null : { date: String(b.date), time: b.slotId === "morning" ? "08:00–12:00" : "13:00–18:00" }; } return { today: today(), multi: true, appointments: appts }; }
    case "bookOptions": return {
      people: people.slice(0, 2).map((p) => ({ subject: p.subject, name: p.name })),
      purposes: ["ฟังผลแล็บ", "เจาะเลือด", "ติดตามอาการ", "โรคเรื้อรัง-รับยาต่อเนื่อง", "ทำแผล", "ฉีดวัคซีน"].map((name, i) => ({ id: `p${i}`, name })),
      days: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((n) => { const d = add(T, n); const wd = new Date(Date.parse(`${d}T12:00:00Z`)).getUTCDay(); return { date: d, slots: [{ id: "morning", label: "ช่วงเช้า", start: "08:00", end: "12:00" }, ...(wd >= 1 && wd <= 5 ? [{ id: "afternoon", label: "ช่วงบ่าย", start: "13:00", end: "18:00" }] : [])] }; }),
    };
    case "bookRequest": { const who = people.find((p) => p.subject === b.subject)?.name ?? ""; const i = bookReqs.findIndex((r) => r.who === who); const r = { id: i >= 0 ? bookReqs[i].id : `r${bookReqs.length + 1}`, who, purpose: b.purposeId === "other" ? String(b.other) : ["ฟังผลแล็บ", "เจาะเลือด", "ติดตามอาการ", "โรคเรื้อรัง-รับยาต่อเนื่อง", "ทำแผล", "ฉีดวัคซีน"][Number(String(b.purposeId).slice(1))], date: String(b.date), time: b.slotId === "afternoon" ? "ช่วงบ่าย 13:00–18:00" : "ช่วงเช้า 08:00–12:00" }; if (i >= 0) bookReqs[i] = r; else bookReqs.push(r); return { today: today(), multi: true, appointments: appts, requests: bookReqs }; }
    case "bookCancel": { const i = bookReqs.findIndex((r) => r.id === b.id); if (i >= 0) bookReqs.splice(i, 1); return { today: today(), multi: true, appointments: appts, requests: bookReqs }; }
    case "addPerson": return { subject: people[2].subject };
    case "start": return { subject: people[0].subject };
  }
  throw new Error("demo: " + action);
}
