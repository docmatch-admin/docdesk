import { createHash } from "node:crypto";
import { pickLanguage } from "./appointment-rules";
import { supabaseAdmin } from "./supabase/admin";
import { withRxUsage } from "./rx-capture";
import { hnVariants, normalizeHn } from "./patient-link-store";
import { bangkokClock, bangkokToday } from "./appointment-rules";
import { LabError, verifyLineIdToken } from "./lab-results-store";
import {
  autoDays, COMPLETE_COURSE_NOTE, confidentPlan, DEFAULT_COMPLETE_COURSE, endDateOf, isCompleteCourse, isVaccineLine, normalizeCourseList, normalizePlan,
  normalizeVaccineCodes, usageText, type Plan,
} from "./health-book-staff-rules";
import { clinicVaccineRows, mergeVaccines, numberDoses, vaccineGroupOf } from "./vaccine-series";
import { extractLabValues, homeTrends, labTrend, patientLabValues, watchCount } from "./lab-values-store";
import { after } from "next/server";
import { labAdvice } from "./lab-advice";
import { patientEkg, patientEkgList, patientEkgUrl, sentEkgHn } from "./ekg-store";
import { pointsBalance, pointsView, redeemPoints, cancelCode as cancelPointsCode, PointsError } from "./health-points";
import { LiffAppointmentError, liffConfirmAppointment, liffRequestReschedule, liffRescheduleOptions, loadClinicSchedule } from "./appointment-store";
import { addDays, rescheduleDays, slotsForDate, type ClinicSchedule } from "./appointment-rules";
import { thaiDate, thaiWeekday } from "./booking-rules";
import {
  bmiFrom, bpLevel, checkBp, checkSugar, daySlots, medActiveOn, medDueOn, isDate, isTime, levelLabel, mealText, mergeThresholds, normalizeDrugName, normalizeHomeCards, parseSubject,
  heightFromBmi, parseHeight, shortHn, subjectOfHn, subjectOfPerson, sugarLevel, type LogLite, type MedLite, type Thresholds, type VitalLevel,
} from "./health-book-rules";
import { facesOf } from "./drug-looks";
import { remindersEnabled } from "./med-reminders";
import { refillOf, type RefillMed } from "./refill-rules";
import { parseRange, summarize, weekly, type ChartPoint } from "./vitals-chart";

/**
 * สมุดสุขภาพ (หน้า LIFF /health) · ทุกฟังก์ชันรับ LINE userId ที่ตรวจ ID token แล้ว
 * สิทธิ์: บัญชี LINE เห็นได้เฉพาะ (1) HN ที่เจ้าหน้าที่ผูกกับแชทของบัญชีนี้ (patient_links) (2) คนที่บัญชีนี้เพิ่มเอง (hb_people)
 * ข้อมูลจากคลินิก: ประวัติตรวจ (his_visit_cache) · ผลแล็บทุกรายการที่มีไฟล์ของ HN ที่ผูกแล้ว (กติกาเดียวกับหน้า "ผลแล็บของฉัน" · รวมผลก่อนผูก LINE) · นัดที่ยังเปิดอยู่
 */
/** id จากหน้าคนไข้: ตรวจรูปแบบคร่าว ๆ (uuid ผิดรูป DB หาไม่เจอ = ไม่พบ) */
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,64}$/.test(v);

export class HbError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

// ---------------------------------------------------------------------------
// ตรวจ ID token: เก็บผลในหน่วยความจำจนหมดอายุ ไม่ต้องถาม LINE ทุกครั้งที่กด (เร็วขึ้นหลายร้อย ms ต่อการกด)
// ---------------------------------------------------------------------------
const tokenCache = new Map<string, { sub: string; exp: number }>();
function tokenExp(idToken: string): number {
  try {
    const p = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number };
    return typeof p.exp === "number" ? p.exp * 1000 : 0;
  } catch { return 0; }
}
export async function lineUserFromToken(idToken: unknown): Promise<string> {
  if (typeof idToken !== "string" || !idToken || idToken.length > 4096) throw new HbError("กรุณาเปิดจาก LINE อีกครั้ง", 401);
  const key = createHash("sha256").update(idToken).digest("base64url");
  const hit = tokenCache.get(key);
  if (hit && hit.exp > Date.now() + 5000) return hit.sub;
  let sub: string;
  try { sub = await verifyLineIdToken(idToken); } catch (e) {
    if (e instanceof LabError) throw new HbError(e.message, e.status);
    throw e;
  }
  if (tokenCache.size > 2000) tokenCache.clear();
  tokenCache.set(key, { sub, exp: tokenExp(idToken) || Date.now() + 10 * 60_000 });
  return sub;
}

// ---------------------------------------------------------------------------
// คนในสมุด
// ---------------------------------------------------------------------------
export interface Person { subject: string; name: string; sub: string; hn: string | null; initial: string; self: boolean; relation: string }

const RELATION_TEXT: Record<string, string> = { self: "ฉัน", child: "ลูก", parent: "พ่อแม่", spouse: "คู่สมรส", other: "ครอบครัว" };
const initialOf = (name: string) => {
  const t = name.replace(/^(นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.|เด็กชาย|เด็กหญิง|น\.ส\.|mr\.?|mrs\.?|ms\.?|miss)\s*/i, "").trim();
  return (t.match(/[ก-ฮA-Za-z0-9]/)?.[0] ?? "?").toUpperCase();
};

/** ทุกคนที่บัญชี LINE นี้ดูได้ · คนไข้เอง (HN) ก่อน แล้ว HN ญาติ แล้วคนที่เพิ่มเอง */
export async function peopleOf(userId: string): Promise<Person[]> {
  return (await lineAccount(userId)).people;
}

/** บัญชี LINE นี้: แชท LINE ทั้งหมดของบัญชี + คนที่ดูได้ */
async function lineAccount(userId: string): Promise<{ convIds: string[]; people: Person[] }> {
  const db = supabaseAdmin();
  let convIds: string[] = [];
  const [{ data: contacts }, { data: own }] = await Promise.all([
    db.from("contacts").select("id, channel_id").eq("external_id", userId),
    db.from("hb_people").select("id, name, relation, created_at").eq("line_user_id", userId).order("created_at"),
  ]);
  const people: Person[] = [];
  const rows = (contacts ?? []) as { id: string; channel_id: string }[];
  if (rows.length) {
    const { data: channels } = await db.from("channels").select("id, type").in("id", [...new Set(rows.map((c) => c.channel_id))]);
    const line = new Set(((channels ?? []) as { id: string; type: string }[]).filter((c) => c.type === "line").map((c) => c.id));
    const ids = rows.filter((c) => line.has(c.channel_id)).map((c) => c.id);
    if (ids.length) {
      const { data: convs } = await db.from("conversations").select("id").in("contact_id", ids);
      convIds = ((convs ?? []) as { id: string }[]).map((c) => c.id);
      if (convIds.length) {
        const { data: links } = await db.from("patient_links").select("hn, role, patient_name, linked_at").in("conversation_id", convIds);
        const byHn = new Map<string, { role: string; name: string | null; at: string }>();
        for (const l of (links ?? []) as { hn: string; role: string | null; patient_name: string | null; linked_at: string }[]) {
          const hn = normalizeHn(l.hn);
          if (!hn) continue;
          const prev = byHn.get(hn);
          const role = l.role === "relative" ? "relative" : "patient";
          // บัญชีเดียวผูก HN เดียวหลายแชท: ถือว่าเป็นคนไข้เองถ้ามีแถวไหนเป็น patient
          byHn.set(hn, { role: prev?.role === "patient" ? "patient" : role, name: prev?.name ?? l.patient_name, at: prev && prev.at < l.linked_at ? prev.at : l.linked_at });
        }
        const missing = [...byHn].filter(([, v]) => !v.name).map(([hn]) => hn);
        if (missing.length) {
          const { data: cache } = await db.from("his_patient_cache").select("hn, full_name").in("hn", missing);
          for (const c of (cache ?? []) as { hn: string; full_name: string | null }[]) { const v = byHn.get(c.hn); if (v) v.name = c.full_name; }
        }
        const sorted = [...byHn].sort((a, b) => (a[1].role === b[1].role ? a[1].at.localeCompare(b[1].at) : a[1].role === "patient" ? -1 : 1));
        for (const [hn, v] of sorted) {
          const name = (v.name ?? "").trim() || `HN ${shortHn(hn)}`;
          const self = v.role === "patient";
          people.push({ subject: subjectOfHn(hn), name, sub: `${self ? "ฉัน" : "ครอบครัว"} HN ${shortHn(hn)}`, hn, initial: initialOf(name), self, relation: self ? "self" : "other" });
        }
      }
    }
  }
  for (const p of (own ?? []) as { id: string; name: string; relation: string }[]) {
    const rel = RELATION_TEXT[p.relation] ?? "ครอบครัว";
    people.push({ subject: subjectOfPerson(p.id), name: p.name, sub: `${rel} บันทึกเอง`, hn: null, initial: initialOf(p.name), self: p.relation === "self", relation: p.relation });
  }
  return { convIds, people };
}

async function personFor(userId: string, subject: unknown): Promise<Person> {
  if (!parseSubject(subject)) throw new HbError("ไม่พบข้อมูลคนนี้", 404);
  const p = (await peopleOf(userId)).find((x) => x.subject === subject);
  if (!p) throw new HbError("ไม่พบข้อมูลคนนี้ในบัญชี LINE ของคุณ", 404);
  return p;
}

// ---------------------------------------------------------------------------
// ค่าที่คนไข้ตั้ง + เกณฑ์
// ---------------------------------------------------------------------------
export interface Prefs { activeSubject: string | null; homeCards: { id: string; on: boolean }[]; textSize: "normal" | "large"; theme: "system" | "light" | "dark"; reminders: boolean; lang: "th" | "en"; /** รูปแบบหน้าแรก: เดิม · แผงยา · ตัวใหญ่ · ท้องฟ้าวันนี้ */ layout: HomeLayout }
export type HomeLayout = "classic" | "sky" | "pack" | "big";
export const HOME_LAYOUTS: HomeLayout[] = ["classic", "sky", "pack", "big"];
/** ภาษาของสมุด = ภาษาที่ตั้งไว้ในแชท (contacts.language) ตัวเดียวกับข้อความนัด/ผลแล็บ · ไทยหรือยังไม่ตั้ง = ไทย ภาษาอื่น = อังกฤษ */
async function contactLang(userId: string): Promise<"th" | "en"> {
  const { data } = await supabaseAdmin().from("contacts").select("language").eq("external_id", userId);
  const langs = ((data ?? []) as { language: string | null }[]).map((c) => c.language);
  return pickLanguage(langs.find((l) => l && l !== "th") ?? langs[0] ?? null);
}
async function prefsOf(userId: string): Promise<Prefs> {
  const [{ data }, lang] = await Promise.all([
    supabaseAdmin().from("hb_prefs").select("*").eq("line_user_id", userId).maybeSingle(),
    contactLang(userId),
  ]);
  const r = data as { active_subject: string | null; home_cards: unknown; text_size: string; theme: string; reminders: boolean; layout?: string } | null;
  return {
    activeSubject: r?.active_subject ?? null,
    homeCards: normalizeHomeCards(r?.home_cards),
    textSize: r?.text_size === "normal" ? "normal" : "large",
    theme: r?.theme === "light" || r?.theme === "dark" ? r.theme : "system",
    reminders: r?.reminders ?? true,
    lang,
    layout: HOME_LAYOUTS.find((x) => x === r?.layout) ?? "classic",
  };
}

export async function updatePrefs(userId: string, p: Record<string, unknown>) {
  const row: Record<string, unknown> = { line_user_id: userId, updated_at: new Date().toISOString() };
  if (p.homeCards !== undefined) row.home_cards = normalizeHomeCards(p.homeCards);
  if (p.textSize === "normal" || p.textSize === "large") row.text_size = p.textSize;
  if (p.theme === "system" || p.theme === "light" || p.theme === "dark") row.theme = p.theme;
  if (HOME_LAYOUTS.some((x) => x === p.layout)) row.layout = p.layout;
  if (typeof p.reminders === "boolean") row.reminders = p.reminders;
  if (p.activeSubject !== undefined) row.active_subject = (await personFor(userId, p.activeSubject)).subject;
  const { error } = await supabaseAdmin().from("hb_prefs").upsert(row, { onConflict: "line_user_id" });
  if (error) throw new HbError("บันทึกการตั้งค่าไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
  // คนไข้เปลี่ยนภาษาในสมุด = เปลี่ยนภาษาของแชทด้วย ทั้งระบบใช้ภาษาเดียวกัน (ข้อความนัด ผลแล็บ ฯลฯ)
  if ((p.lang === "th" || p.lang === "en") && p.lang !== (await contactLang(userId))) {
    await supabaseAdmin().from("contacts").update({ language: p.lang, language_locked: true }).eq("external_id", userId);
  }
  return prefsOf(userId);
}

export async function thresholds(): Promise<Thresholds> {
  const { data } = await supabaseAdmin().from("settings").select("value").eq("key", "health_book_thresholds").maybeSingle();
  return mergeThresholds((data as { value?: unknown } | null)?.value);
}

// ---------------------------------------------------------------------------
// หน้าแรก: เรียกครั้งเดียวได้ทุกอย่างของวันนี้
// ---------------------------------------------------------------------------
interface VitalRow { id: string; kind: "bp" | "sugar"; sys: number | null; dia: number | null; pulse: number | null; glucose: number | null; meal: "before" | "after" | null; measured_at: string; source: "self" | "clinic" | "cgm" }
export interface VitalView { id: string; kind: "bp" | "sugar"; sys: number | null; dia: number | null; pulse: number | null; glucose: number | null; meal: "before" | "after" | null; at: string; source: string; level: VitalLevel; label: string; mine: boolean }
const VITAL_COLS = "id, kind, sys, dia, pulse, glucose, meal, measured_at, source";
const viewVital = (v: VitalRow, t: Thresholds): VitalView => {
  const level = v.kind === "bp" ? bpLevel(v.sys ?? 0, v.dia ?? 0, v.source, t) : sugarLevel(v.glucose ?? 0, v.meal, t);
  return { id: v.id, kind: v.kind, sys: v.sys, dia: v.dia, pulse: v.pulse, glucose: v.glucose, meal: v.meal, at: v.measured_at, source: v.source, level, label: levelLabel(v.kind, level), mine: v.source === "self" };
};

const MED_COLS = "id, name, dose, times, meal, start_date, end_date, source, remind, active, method, note, prn, alt_day, icode, vn";
type MedRow = MedLite & { icode?: string | null; vn?: string | null; source: "clinic" | "self"; remind: boolean; method: string | null; note: string | null };

async function todayMeds(subject: string, day: string) {
  const db = supabaseAdmin();
  const { data } = await db.from("hb_meds").select(MED_COLS).eq("subject", subject).eq("active", true).order("created_at");
  const meds = (data ?? []) as MedRow[];
  const ids = meds.map((m) => m.id);
  const { data: logs } = ids.length ? await db.from("hb_med_logs").select("med_id, slot, taken_at").in("med_id", ids).eq("day", day) : { data: [] };
  return { meds, logs: (logs ?? []) as LogLite[] };
}

/** ใส่รูปยา (สีจริงที่ตั้งไว้ / เป็นแคปซูล) ให้ยาแต่ละตัวในมื้อ · อ่านไม่ได้ = ใช้รูปกลาง */
async function withFaces(slots: ReturnType<typeof daySlots>, meds: MedRow[]) {
  const due = new Set(slots.flatMap((x) => x.items.map((i) => i.medId)));
  const faces = await facesOf(meds.filter((m) => due.has(m.id))).catch(() => null);
  return faces?.size ? slots.map((x) => ({ ...x, items: x.items.map((i) => ({ ...i, ...faces.get(i.medId) })) })) : slots;
}

export interface VaccineView { id: string; name: string; doseNo: number; doseTotal: number | null; givenOn: string; nextDue: string | null; place: string | null; source: "clinic" | "self"; fromAppt?: boolean }
const VAX_COLS = "id, name, dose_no, dose_total, given_on, next_due, place, source";
const viewVax = (v: { id: string; name: string; dose_no: number; dose_total: number | null; given_on: string; next_due: string | null; place: string | null; source: "clinic" | "self" }): VaccineView =>
  ({ id: v.id, name: v.source === "clinic" ? vaccineGroupOf(v.name, v.name) : v.name, doseNo: v.dose_no, doseTotal: v.dose_total, givenOn: v.given_on, nextDue: v.next_due, place: v.place, source: v.source });

/** วัคซีนในสมุด + เข็มที่ฉีดแล้วจากนัดชุดวัคซีนของ HN (ระบบนัด) */
async function withSeries(list: VaccineView[], hn: string | null): Promise<VaccineView[]> {
  if (!hn) return list;
  return numberDoses(mergeVaccines(list, await clinicVaccineRows(hn).catch(() => [])) as VaccineView[]);
}

/** เข็มถัดไปที่ยังไม่ถึง (next_due ไม่น้อยกว่าวันนี้ และยังไม่มีเข็มถัดไปบันทึกแล้ว) */
function nextDose(list: VaccineView[], today: string) {
  const byName = new Map<string, VaccineView[]>();
  for (const v of list) (byName.get(v.name) ?? byName.set(v.name, []).get(v.name)!).push(v);
  let best: { name: string; doseNo: number; due: string } | null = null;
  for (const [name, vs] of byName) {
    // วันนัดเข็มถัดไปจากแถวไหนก็ได้ (สมุด/นัดชุดวัคซีน) ที่ยังไม่ถึงและหลังเข็มล่าสุดที่ฉีดแล้ว
    const lastGiven = vs.reduce((m, v) => (v.givenOn > m ? v.givenOn : m), "");
    const maxDose = Math.max(...vs.map((v) => v.doseNo));
    const total = vs.find((v) => v.doseTotal)?.doseTotal ?? null;
    if (total && maxDose >= total) continue;
    const due = vs.map((v) => v.nextDue).filter((d): d is string => !!d && d >= today && d > lastGiven).sort()[0];
    if (due && (!best || due < best.due)) best = { name, doseNo: maxDose + 1, due };
  }
  return best;
}

/** กราฟแนวโน้มค่าเดียวของคนนี้ (เฉพาะ HN ที่มีผลแล็บ) */
export async function trendData(userId: string, subject: unknown, name: unknown, unit: unknown) {
  const p = await personFor(userId, subject);
  if (!p.hn) throw new HbError("ไม่พบข้อมูล", 404);
  try { return await labTrend(p.hn, name, unit); } catch (e) { if (e instanceof Error && e.name === "LabValuesError") throw new HbError(e.message, (e as { status?: number }).status ?? 400); throw e; }
}

/** ส่วนสูงของสมุดนี้: ค่าที่กรอก (heightCm) หรือประมาณจากน้ำหนัก/BMI ล่าสุดของคลินิก (estimate) */
export async function bodyOf(subject: string, hn: string | null): Promise<{ heightCm: number | null; estimate: number | null }> {
  const db = supabaseAdmin();
  const { data } = await db.from("hb_body").select("height_cm").eq("subject", subject).maybeSingle();
  const h = (data as { height_cm: number | string } | null)?.height_cm;
  if (h != null) return { heightCm: Number(h), estimate: null };
  if (!hn) return { heightCm: null, estimate: null };
  const { data: v } = await db.from("his_visit_cache").select("bw, bmi").eq("hn", hn).not("bw", "is", null).not("bmi", "is", null).order("visit_date", { ascending: false }).limit(1);
  const r = ((v ?? []) as { bw: number | string; bmi: number | string }[])[0];
  return { heightCm: null, estimate: r ? heightFromBmi(Number(r.bw), Number(r.bmi)) : null };
}

/** คนไข้กรอก/แก้/ล้างส่วนสูงของตัวเองหรือคนในสมุด (ว่าง = ล้าง) */
export async function setHeight(userId: string, b: Record<string, unknown>) {
  const p = await personFor(userId, b.subject);
  const db = supabaseAdmin();
  if (b.height === "" || b.height === null) {
    await db.from("hb_body").delete().eq("subject", p.subject);
  } else {
    const h = parseHeight(b.height);
    if (h == null) throw new HbError("ส่วนสูงต้องอยู่ระหว่าง 50–250 ซม.");
    const { error } = await db.from("hb_body").upsert({ subject: p.subject, height_cm: h, updated_by: "patient", updated_at: new Date().toISOString() }, { onConflict: "subject" });
    if (error) throw new HbError("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
  }
  return bodyOf(p.subject, p.hn);
}

export async function homeData(userId: string, subject?: unknown, now = Date.now()) {
  const [{ people, convIds }, prefs, t] = await Promise.all([lineAccount(userId), prefsOf(userId), thresholds()]);
  if (!people.length) return { people, prefs, active: null, isNew: true };
  const want = (typeof subject === "string" && people.find((p) => p.subject === subject)) || people.find((p) => p.subject === prefs.activeSubject) || people[0];
  const day = bangkokToday(now), clock = bangkokClock(now);
  const db = supabaseAdmin();
  // เปิดสมุด = ใช้สมุด (หน้าเจ้าหน้าที่) · บันทึกหลังตอบ ไม่ทำให้เปิดช้า
  after(() => markOpened(userId, want.subject, now));
  const [{ meds, logs }, { data: bp }, { data: sugar }, { data: vax }, { count: everMeds }, { data: lab }, appts] = await Promise.all([
    todayMeds(want.subject, day),
    db.from("hb_vitals").select(VITAL_COLS).eq("subject", want.subject).eq("kind", "bp").order("measured_at", { ascending: false }).limit(1),
    db.from("hb_vitals").select(VITAL_COLS).eq("subject", want.subject).eq("kind", "sugar").order("measured_at", { ascending: false }).limit(1),
    db.from("hb_vaccines").select(VAX_COLS).eq("subject", want.subject).order("given_on", { ascending: false }).limit(50),
    db.from("hb_meds").select("id", { count: "exact", head: true }).eq("subject", want.subject),
    want.hn
      ? db.from("lab_results").select("id, order_datetime, notified_at, first_viewed_at").eq("patient_id", want.hn).not("pdf_path", "is", null).order("order_datetime", { ascending: false }).limit(1)
      : Promise.resolve({ data: [] }),
    openAppointments([want], want.self ? convIds : [], now),
  ]);
  const lastLab = ((lab ?? []) as { id: string; order_datetime: string | null; notified_at: string | null; first_viewed_at: string | null }[])[0];
  // นัดของคนที่กำลังดู: HN ตรงกัน หรือนัดที่ยังไม่มี HN ที่ส่งถึงแชทของบัญชีนี้ (เฉพาะตอนดูของตัวเอง)
  const nextAppt = appts.find((a) => (want.hn ? a.hn === want.hn : true) || (!a.hn && want.self)) ?? null;
  const plain = daySlots(meds, logs, day, clock);
  // ที่เหลือดึงพร้อมกันทีเดียว (เดิมรอทีละอย่าง)
  const [vaccines, points, body, trends, watch, refill, remindOn, slots, week] = await Promise.all([
    withSeries(((vax ?? []) as Parameters<typeof viewVax>[0][]).map(viewVax), want.hn),
    pointsBalance(want.subject, now).catch(() => null),
    bodyOf(want.subject, want.hn),
    want.hn ? homeTrends(want.hn).catch(() => []) : Promise.resolve([]),
    lastLab ? watchCount(lastLab.id) : Promise.resolve(null),
    want.hn ? patientRefill(want, meds, nextAppt?.date ?? null, want.self ? convIds : [], day, now).catch(() => null) : Promise.resolve(null),
    remindersEnabled().catch(() => false),
    withFaces(plain, meds),
    prefs.layout === "sky" ? weekLines(want.subject, t, now).catch(() => null) : Promise.resolve(null),
  ]);
  return {
    points, refill, remindOn, week,
    people, prefs, active: want, isNew: false, today: day, clock, body, trends,
    slots, takenCount: slots.reduce((n, s) => n + s.items.filter((i) => i.taken).length, 0), doseCount: slots.reduce((n, s) => n + s.items.length, 0),
    hasMeds: (everMeds ?? 0) > 0,
    bp: (bp ?? [])[0] ? viewVital((bp as VitalRow[])[0], t) : null,
    sugar: (sugar ?? [])[0] ? viewVital((sugar as VitalRow[])[0], t) : null,
    vaccine: nextDose(vaccines, day),
    lab: lastLab && watch ? { id: lastLab.id, date: (lastLab.notified_at ?? lastLab.order_datetime ?? "").slice(0, 10), isNew: !lastLab.first_viewed_at, watch: watch.n, watchLevel: watch.worst } : null,
    appt: nextAppt ? { date: nextAppt.date, time: nextAppt.time, purpose: nextAppt.purpose } : null,
  };
}

/** เส้นเล็ก 7 วันของหน้าแรกแบบท้องฟ้า: ความดันตัวบน / น้ำตาล + ช่วงปกติ */
export interface WeekLine { values: number[]; band: [number, number] }
async function weekLines(subject: string, t: Thresholds, now: number): Promise<{ bp: WeekLine; sugar: WeekLine }> {
  const { data } = await supabaseAdmin().from("hb_vitals").select("kind, sys, glucose").eq("subject", subject).gte("measured_at", new Date(now - 7 * 86400_000).toISOString()).order("measured_at", { ascending: false }).limit(60);
  const rows = (data ?? []) as { kind: string; sys: number | null; glucose: number | null }[];
  const pick = (k: "bp" | "sugar") => rows.flatMap((r) => { const v = r.kind === k ? (k === "bp" ? r.sys : r.glucose) : null; return v == null ? [] : [Number(v)]; }).slice(0, 14).reverse();
  return { bp: { values: pick("bp"), band: [t.bpHome.lowSys, t.bpHome.highSys] }, sugar: { values: pick("sugar"), band: [t.sugar.low, t.sugar.beforeMax] } };
}

/** ยาใกล้หมดที่จะเตือนบนหน้าแรก: มีนัดหรือคำขอนัดก่อนยาหมดอยู่แล้ว = ไม่ขึ้น */
async function patientRefill(p: Person, meds: MedRow[], apptDate: string | null, convIds: string[], day: string, now: number) {
  const course = await courseList();
  const r = refillOf(meds as RefillMed[], day, (n) => isCompleteCourse(n, course));
  if (!r) return null;
  const limit = r.endDate > day ? r.endDate : addDays(day, 3);
  if (apptDate && apptDate <= limit) return null;
  const asked = (await pendingBookingRequests(convIds, now)).some((b) => !b.who || b.who === p.name);
  return asked ? null : r;
}

/** เริ่มใช้ครั้งแรก (บัญชียังไม่ผูก HN และยังไม่มีใครในสมุด): สร้างตัวเองเป็นคนแรก ชื่อจากโปรไฟล์ LINE */
export async function startBook(userId: string, displayName: unknown) {
  const people = await peopleOf(userId);
  if (people.length) return { subject: people[0].subject };
  const name = typeof displayName === "string" && displayName.trim() ? displayName.trim().slice(0, 80) : "ฉัน";
  const { data, error } = await supabaseAdmin().from("hb_people").insert({ line_user_id: userId, name, relation: "self" }).select("id").single();
  if (error || !data) throw new HbError("เริ่มใช้งานไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
  return { subject: subjectOfPerson((data as { id: string }).id) };
}

export async function addPerson(userId: string, b: Record<string, unknown>) {
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  if (!name) throw new HbError("กรอกชื่อ-นามสกุล");
  const relation = ["child", "parent", "spouse", "other"].includes(String(b.relation)) ? String(b.relation) : "other";
  const birth = isDate(b.birthDate) ? b.birthDate : null;
  const { count } = await supabaseAdmin().from("hb_people").select("id", { count: "exact", head: true }).eq("line_user_id", userId);
  if ((count ?? 0) >= 20) throw new HbError("เพิ่มได้ไม่เกิน 20 คน");
  const { data, error } = await supabaseAdmin().from("hb_people").insert({ line_user_id: userId, name, relation, birth_date: birth }).select("id").single();
  if (error || !data) throw new HbError("เพิ่มไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
  return { subject: subjectOfPerson((data as { id: string }).id) };
}

// ---------------------------------------------------------------------------
// ยา
// ---------------------------------------------------------------------------
export async function medsData(userId: string, subject: unknown, now = Date.now()) {
  const p = await personFor(userId, subject);
  const day = bangkokToday(now), clock = bangkokClock(now);
  const { meds, logs } = await todayMeds(p.subject, day);
  const slots = await withFaces(daySlots(meds, logs, day, clock), meds);
  // ยาใช้เมื่อมีอาการ: ครั้งที่ใช้วันนี้ (เวลา)
  const uses = new Map<string, string[]>();
  for (const l of logs) if (meds.some((m) => m.prn && m.id === l.med_id)) (uses.get(l.med_id) ?? uses.set(l.med_id, []).get(l.med_id)!).push(l.slot);
  const clinic = p.hn ? await clinicDrugs(p.subject, p.hn, day, meds).catch(() => []) : [];
  const { data: reqs } = await supabaseAdmin().from("hb_med_requests").select("med_id").eq("subject", p.subject).eq("kind", "change").eq("status", "open");
  const changeAsked = new Set(((reqs ?? []) as { med_id: string | null }[]).map((r) => r.med_id));
  const course = await courseList();
  return {
    subject: p.subject, today: day, clock, slots, clinic, remindOn: await remindersEnabled().catch(() => false),
    meds: meds.filter((m) => medActiveOn(m, day) || !m.end_date || m.end_date >= day).map((m) => ({
      id: m.id, name: m.name, dose: m.dose, times: [...m.times].sort(), meal: m.meal, startDate: m.start_date, endDate: m.end_date, source: m.source, remind: m.remind,
      dueToday: slots.some((s) => s.items.some((i) => i.medId === m.id)),
      method: m.method, note: m.note, prn: !!m.prn, altDay: !!m.alt_day, usage: usageText(m), how: usageText({ ...m, times: [] }), usedToday: (uses.get(m.id) ?? []).sort(),
      // ยาที่คลินิกสั่ง: คนไข้ย้ายเวลาเตือนได้ (จำนวนครั้งเท่าเดิม) · ขนาด/จำนวนครั้งต้องขอเจ้าหน้าที่ · ยาที่ต้องกินจนหมดย้ายเวลาได้อย่างเดียว
      course: m.source === "clinic" && isCompleteCourse(m.name, course), changeAsked: changeAsked.has(m.id),
    })),
  };
}

function medInput(b: Record<string, unknown>) {
  const name = typeof b.name === "string" ? normalizeDrugName(b.name) : "";
  if (!name) throw new HbError("กรอกชื่อยา");
  const prn = b.prn === true;
  const times = prn ? [] : Array.isArray(b.times) ? [...new Set(b.times.filter(isTime))].sort() : [];
  if (!times.length && !prn) throw new HbError("เลือกเวลากินอย่างน้อย 1 เวลา หรือเลือก ใช้เมื่อมีอาการ");
  const start = isDate(b.startDate) ? b.startDate : bangkokToday();
  const end = isDate(b.endDate) ? b.endDate : null;
  if (end && end < start) throw new HbError("วันสุดท้ายต้องไม่ก่อนวันเริ่ม");
  const dose = typeof b.dose === "string" ? b.dose.trim().slice(0, 40) || null : null;
  const meal = b.meal === "before" || b.meal === "after" ? b.meal : null;
  return { name, dose, times, meal, start_date: start, end_date: end, remind: !prn && b.remind === true, prn };
}

export async function addMed(userId: string, b: Record<string, unknown>) {
  const p = await personFor(userId, b.subject);
  const { data, error } = await supabaseAdmin().from("hb_meds").insert({ subject: p.subject, source: "self", active: true, created_by: userId, ...medInput(b) }).select("id").single();
  if (error || !data) throw new HbError("บันทึกยาไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
  return { id: (data as { id: string }).id };
}

async function ownedMed(userId: string, medId: unknown) {
  if (!isId(medId)) throw new HbError("ไม่พบยานี้", 404);
  const { data } = await supabaseAdmin().from("hb_meds").select("id, subject, source").eq("id", medId).maybeSingle();
  const m = data as { id: string; subject: string; source: string } | null;
  if (!m) throw new HbError("ไม่พบยานี้", 404);
  await personFor(userId, m.subject);
  return m;
}

/** แก้ยา: ยาที่บันทึกเองแก้ได้ทุกช่อง · ยาที่คลินิกสั่งแก้ได้แค่เปิด/ปิดเตือน (ข้อมูลยาให้เจ้าหน้าที่แก้ใน DocDesk) */
export async function updateMed(userId: string, b: Record<string, unknown>) {
  const m = await ownedMed(userId, b.medId);
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof b.remind === "boolean") patch.remind = b.remind;
  if (Array.isArray(b.times)) {
    // ย้ายเวลาเตือนของยาที่คลินิกสั่ง: จำนวนครั้งต่อวันต้องเท่าเดิม
    const { data: cur } = await supabaseAdmin().from("hb_meds").select("times, prn").eq("id", m.id).maybeSingle();
    const c = cur as { times: string[]; prn: boolean } | null;
    const times = [...new Set(b.times.filter(isTime))].sort();
    if (!c || c.prn) throw new HbError("ยานี้ไม่มีเวลาเตือน");
    if (times.length !== (c.times ?? []).length) throw new HbError(`เลือกให้ครบ ${(c.times ?? []).length} เวลา ถ้าต้องการเปลี่ยนจำนวนครั้ง กดขอแก้วิธีกิน`);
    patch.times = times;
    if (m.source === "clinic") patch.patient_times = true;
  }
  if (b.fields && typeof b.fields === "object") {
    if (m.source !== "self") throw new HbError("ยาที่คลินิกสั่ง แก้ได้ที่คลินิก", 403);
    Object.assign(patch, medInput(b.fields as Record<string, unknown>));
  }
  if (b.stop === true) patch.active = false;
  await supabaseAdmin().from("hb_meds").update(patch).eq("id", m.id);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// ยาจาก visit ที่ยังไม่อยู่ในสมุด: ยาของ visit ล่าสุด + ยาที่คาดว่ายังเหลือ ณ วันนี้
// วิธีกินที่รู้แล้ว (ที่เจ้าหน้าที่เคยบันทึก → วิธีใช้ใน iService ที่อ่านได้ครบ) = คนไข้กดเปิดเตือนได้เลย · ไม่รู้ = กดขอให้เจ้าหน้าที่ใส่
// ---------------------------------------------------------------------------
export interface ClinicDrug { vn: string; icode: string; name: string; visitDate: string; endDate: string | null; usage: string | null; note: string | null; known: boolean; requested: boolean; course: boolean }
const CLINIC_LOOKBACK_DAYS = 180;
async function courseList(): Promise<string[]> {
  const { data } = await supabaseAdmin().from("settings").select("value").eq("key", "health_book_complete_course").maybeSingle();
  const v = (data as { value?: unknown } | null)?.value;
  return Array.isArray(v) ? normalizeCourseList(v) : DEFAULT_COMPLETE_COURSE;
}
/** วิธีใช้ที่คนนี้ได้ครั้งล่าสุด (ยาจากคลินิก ย้อนหลัง 1 ปี) · ใช้ก่อน preset ของยา */
async function lastPlansOf(subject: string, icodes: string[], day: string): Promise<Map<string, Plan>> {
  const out = new Map<string, Plan>();
  if (!icodes.length) return out;
  const since = new Date(Date.parse(`${day}T12:00:00Z`) - 365 * 86400_000).toISOString().slice(0, 10);
  const { data } = await supabaseAdmin().from("hb_meds").select("icode, dose, method, meal, times, prn, alt_day, note")
    .eq("subject", subject).eq("source", "clinic").in("icode", [...new Set(icodes)]).gte("start_date", since)
    .order("start_date", { ascending: false }).order("created_at", { ascending: false }).limit(500);
  for (const m of (data ?? []) as { icode: string; dose: string | null; method: string | null; meal: Plan["meal"]; times: string[] | null; prn: boolean; alt_day: boolean; note: string | null }[]) {
    if (!out.has(m.icode)) out.set(m.icode, { dose: m.dose ?? "", method: m.method ?? "รับประทาน", meal: m.meal, times: m.times ?? [], prn: m.prn, altDay: m.alt_day, note: m.note ?? "" });
  }
  return out;
}
/** วิธีกิน: ที่หมอสั่ง (EHP CiS) ก่อน → ที่จำไว้ / ตั้งต้นของยา */
async function knownPlan(icode: string, usage: string | null, unit: string | null, preset: Map<string, Plan>): Promise<Plan | null> {
  return (usage ? confidentPlan(usage.replace(/^#\s*/, "").replace(/วันละ\s*(\d)\s*เวลา/g, "วันละ $1 ครั้ง"), unit) : null) ?? preset.get(icode) ?? null;
}
async function clinicDrugs(subject: string, hn: string, day: string, inBook: { name: string; vn?: string | null; icode?: string | null; active?: boolean }[]): Promise<ClinicDrug[]> {
  const db = supabaseAdmin();
  const since = new Date(Date.parse(`${day}T12:00:00Z`) - CLINIC_LOOKBACK_DAYS * 86400_000).toISOString().slice(0, 10);
  const { data: vs } = await db.from("his_visit_cache").select("vn, visit_date").in("hn", hnVariants(hn)).gte("visit_date", since).order("visit_date", { ascending: false }).limit(60);
  const visits = (vs ?? []) as { vn: string; visit_date: string }[];
  if (!visits.length) return [];
  const [{ data: lines }, { data: codes }, { data: booked }, { data: reqs }, course] = await Promise.all([
    db.from("his_visit_drug_cache").select("vn, icode, drug_name, qty, unit, usage_text").in("vn", visits.map((v) => v.vn)).limit(1000),
    db.from("settings").select("value").eq("key", "health_book_vaccine_codes").maybeSingle(),
    db.from("hb_meds").select("vn, icode, name, active").eq("subject", subject),
    db.from("hb_med_requests").select("vn, icode").eq("subject", subject).eq("kind", "setup").eq("status", "open"),
    courseList(),
  ]);
  const vax = normalizeVaccineCodes((codes as { value?: unknown } | null)?.value);
  const all = (await withRxUsage((lines ?? []) as { vn: string; icode: string; drug_name: string; qty: number | string | null; unit: string | null; usage_text: string | null }[]))
    .filter((l) => !isVaccineLine(l.icode, l.drug_name, vax));
  const dateOf = new Map(visits.map((v) => [v.vn, v.visit_date]));
  const latestVn = visits.find((v) => all.some((l) => l.vn === v.vn))?.vn;
  const bookRows = [...((booked ?? []) as { vn: string | null; icode: string | null; name: string; active: boolean }[]), ...inBook];
  const inBookKey = new Set(bookRows.filter((m) => m.vn && m.icode).map((m) => `${m.vn}:${m.icode}`));
  const activeNames = new Set(bookRows.filter((m) => m.active !== false).map((m) => m.name.toUpperCase()));
  const asked = new Set(((reqs ?? []) as { vn: string; icode: string }[]).map((r) => `${r.vn}:${r.icode}`));
  const { data: pr } = all.length ? await db.from("hb_drug_presets").select("icode, plan").in("icode", [...new Set(all.map((l) => l.icode))]) : { data: [] };
  const preset = new Map<string, Plan>();
  for (const r of (pr ?? []) as { icode: string; plan: unknown }[]) { const pl = normalizePlan(r.plan); if (pl) preset.set(r.icode, pl); }
  for (const [icode, pl] of await lastPlansOf(subject, all.map((l) => l.icode), day)) preset.set(icode, pl);
  const out: ClinicDrug[] = [];
  const seen = new Set<string>();
  for (const l of all.sort((a, b) => dateOf.get(b.vn)!.localeCompare(dateOf.get(a.vn)!))) {
    const name = normalizeDrugName(l.drug_name);
    // ยาตัวเดียวกันเอาครั้งล่าสุด · อยู่ในสมุดแล้วไม่ต้องขึ้น
    if (seen.has(name) || inBookKey.has(`${l.vn}:${l.icode}`) || activeNames.has(name)) { seen.add(name); continue; }
    seen.add(name);
    const visitDate = dateOf.get(l.vn)!;
    const plan = await knownPlan(l.icode, l.usage_text, l.unit, preset);
    const qty = l.qty == null ? null : Number(l.qty);
    const days = plan ? autoDays(qty, l.unit, plan.dose, plan.times.length, plan) : null;
    const endDate = endDateOf(visitDate, days);
    // แสดง: visit ล่าสุดทุกตัว · visit ก่อนหน้าเฉพาะที่คำนวณได้ว่ายังเหลือถึงวันนี้
    if (l.vn !== latestVn && !(endDate && endDate >= day)) continue;
    if (endDate && endDate < day) continue;
    const isCourse = isCompleteCourse(name, course);
    const p = plan ? { ...plan, note: plan.note || (isCourse ? COMPLETE_COURSE_NOTE : "") } : null;
    out.push({ vn: l.vn, icode: l.icode, name, visitDate, endDate, usage: p ? usageText({ dose: p.dose, times: p.times, meal: p.meal, method: p.method, prn: p.prn, alt_day: p.altDay }) : null,
      note: p?.note || null, known: !!p, requested: asked.has(`${l.vn}:${l.icode}`), course: isCourse });
  }
  return out;
}

/** คนไข้กดเปิดเตือนยาที่รู้วิธีกินแล้ว → เข้าสมุดเป็นยาที่คลินิกสั่ง (เตือนเปิด) */
export async function startClinicMed(userId: string, b: Record<string, unknown>, now = Date.now()) {
  const p = await personFor(userId, b.subject);
  if (!p.hn) throw new HbError("ไม่พบยานี้", 404);
  const day = bangkokToday(now);
  const list = await clinicDrugs(p.subject, p.hn, day, []);
  const d = list.find((x) => x.vn === b.vn && x.icode === b.icode);
  if (!d) throw new HbError("ไม่พบยานี้ หรืออยู่ในสมุดแล้ว", 404);
  if (!d.known) throw new HbError("ยานี้ยังไม่มีวิธีกิน กดขอให้เจ้าหน้าที่ใส่ให้");
  const db = supabaseAdmin();
  const { data: line } = await db.from("his_visit_drug_cache").select("vn, icode, drug_name, qty, unit, usage_text").eq("vn", d.vn).eq("icode", d.icode).maybeSingle();
  const l = line ? (await withRxUsage([line as { vn: string; icode: string; drug_name: string; qty: number | string | null; unit: string | null; usage_text: string | null }]))[0] : null;
  const { data: pr } = await db.from("hb_drug_presets").select("plan").eq("icode", d.icode).maybeSingle();
  const rx = l?.usage_text ? confidentPlan(l.usage_text.replace(/^#\s*/, "").replace(/วันละ\s*(\d)\s*เวลา/g, "วันละ $1 ครั้ง"), l.unit) : null;
  const plan = rx ?? (await lastPlansOf(p.subject, [d.icode], day)).get(d.icode) ?? normalizePlan((pr as { plan?: unknown } | null)?.plan);
  if (!plan) throw new HbError("ยานี้ยังไม่มีวิธีกิน กดขอให้เจ้าหน้าที่ใส่ให้");
  const { error } = await db.from("hb_meds").insert({
    subject: p.subject, name: d.name, dose: plan.dose || null, times: plan.prn ? [] : plan.times, meal: plan.method === "รับประทาน" ? plan.meal : null,
    method: plan.method, note: d.note, prn: plan.prn, alt_day: plan.altDay, start_date: d.visitDate, end_date: d.endDate,
    source: "clinic", vn: d.vn, icode: d.icode, remind: !plan.prn, active: true, created_by: userId,
  });
  if (error) throw new HbError("บันทึกไม่สำเร็จ", 500);
  return medsData(userId, p.subject, now);
}

/** คนไข้ขอ: setup = ให้เจ้าหน้าที่ใส่วิธีกินยาจาก visit · change = ขอแก้วิธีกินยาที่อยู่ในสมุด */
export async function requestMed(userId: string, b: Record<string, unknown>, now = Date.now()) {
  const note = typeof b.note === "string" ? b.note.replace(/\s+/g, " ").trim().slice(0, 300) || null : null;
  const db = supabaseAdmin();
  if (b.kind === "change") {
    const m = await ownedMed(userId, b.medId);
    if (m.source !== "clinic") throw new HbError("ยาที่บันทึกเองแก้ได้เลย");
    if (!note) throw new HbError("พิมพ์วิธีกินที่ต้องการ");
    const p = await personFor(userId, m.subject);
    const { error } = await db.from("hb_med_requests").insert({ subject: m.subject, hn: p.hn, med_id: m.id, kind: "change", note, status: "open", created_by: userId, created_at: new Date(now).toISOString() });
    if (error) throw new HbError("ส่งคำขอไม่สำเร็จ", 500);
    return medsData(userId, m.subject, now);
  }
  const p = await personFor(userId, b.subject);
  if (!p.hn) throw new HbError("ไม่พบยานี้", 404);
  const d = (await clinicDrugs(p.subject, p.hn, bangkokToday(now), [])).find((x) => x.vn === b.vn && x.icode === b.icode);
  if (!d) throw new HbError("ไม่พบยานี้ หรืออยู่ในสมุดแล้ว", 404);
  if (!d.requested) {
    const { error } = await db.from("hb_med_requests").insert({ subject: p.subject, hn: p.hn, vn: d.vn, icode: d.icode, kind: "setup", note, status: "open", created_by: userId, created_at: new Date(now).toISOString() });
    if (error && error.code !== "23505") throw new HbError("ส่งคำขอไม่สำเร็จ", 500);
  }
  return medsData(userId, p.subject, now);
}

/** กด "กดเมื่อกิน" / ยกเลิก · มื้อต้องเป็นเวลาของยานั้นวันนี้ */
/** ยาใช้เมื่อมีอาการ: บันทึกว่าใช้ตอนนี้ (ใช้ได้หลายครั้งต่อวัน) · undo = ลบครั้งล่าสุดของวันนี้ */
export async function usePrn(userId: string, b: Record<string, unknown>, now = Date.now()) {
  const m = await ownedMed(userId, b.medId);
  const db = supabaseAdmin();
  const { data } = await db.from("hb_meds").select("prn").eq("id", m.id).maybeSingle();
  if (!(data as { prn?: boolean } | null)?.prn) throw new HbError("ยานี้ไม่ใช่ยาใช้เมื่อมีอาการ");
  const day = bangkokToday(now);
  if (b.undo === true) {
    const { data: last } = await db.from("hb_med_logs").select("slot").eq("med_id", m.id).eq("day", day);
    const slot = ((last ?? []) as { slot: string }[]).map((r) => r.slot).sort().at(-1);
    if (slot) await db.from("hb_med_logs").delete().eq("med_id", m.id).eq("day", day).eq("slot", slot);
  } else {
    await db.from("hb_med_logs").upsert({ med_id: m.id, day, slot: bangkokClock(now), via: "app", taken_at: new Date(now).toISOString() }, { onConflict: "med_id,day,slot", ignoreDuplicates: true });
  }
  return medsData(userId, m.subject, now);
}

export async function markDose(userId: string, b: Record<string, unknown>, now = Date.now()) {
  const m = await ownedMed(userId, b.medId);
  if (!isTime(b.slot)) throw new HbError("ไม่พบมื้อนี้");
  const day = bangkokToday(now);
  const db = supabaseAdmin();
  const { data } = await db.from("hb_meds").select("times").eq("id", m.id).maybeSingle();
  if (!((data as { times: string[] } | null)?.times ?? []).includes(b.slot)) throw new HbError("ไม่พบมื้อนี้");
  if (b.taken === false) await db.from("hb_med_logs").delete().eq("med_id", m.id).eq("day", day).eq("slot", b.slot);
  else await db.from("hb_med_logs").upsert({ med_id: m.id, day, slot: b.slot, via: "app", taken_at: new Date(now).toISOString() }, { onConflict: "med_id,day,slot", ignoreDuplicates: true });
  return medsData(userId, m.subject, now);
}

// ---------------------------------------------------------------------------
// ความดัน / น้ำตาล
// ---------------------------------------------------------------------------
export async function vitalsData(userId: string, subject: unknown, kind: unknown, now = Date.now(), rawRange: unknown = 7) {
  const p = await personFor(userId, subject);
  const k = kind === "sugar" ? "sugar" : "bp";
  const range = parseRange(rawRange);
  const today = bangkokToday(now);
  const firstDay = addDays(today, -(range === 90 ? 13 * 7 - 1 : range - 1));
  const from = new Date(`${firstDay}T00:00:00+07:00`).toISOString();
  const db = supabaseAdmin();
  const [t, { data: rows }, { data: recent }, meds] = await Promise.all([
    thresholds(),
    db.from("hb_vitals").select(VITAL_COLS).eq("subject", p.subject).eq("kind", k).gte("measured_at", from).order("measured_at", { ascending: false }).limit(1000),
    db.from("hb_vitals").select(VITAL_COLS).eq("subject", p.subject).eq("kind", k).order("measured_at", { ascending: false }).limit(20),
    range === 90 ? Promise.resolve({}) : doseDays(p.subject, firstDay, today),
  ]);
  const raw: ChartPoint[] = ((rows ?? []) as VitalRow[]).reverse().map((v) => ({ id: v.id, at: v.measured_at, sys: v.sys, dia: v.dia, glucose: v.glucose, meal: v.meal, source: v.source, n: 1 }));
  return { subject: p.subject, kind: k, thresholds: t, today, range, points: range === 90 ? weekly(raw, today) : raw, summary: summarize(raw), doses: meds, recent: ((recent ?? []) as VitalRow[]).map((v) => viewVital(v, t)) };
}

/** กินยาครบไหมต่อวัน (เฉพาะวันที่มียาต้องกิน): { "2027-01-02": { got, all } } · ไว้ดูคู่กับค่าในกราฟ */
async function doseDays(subject: string, from: string, to: string): Promise<Record<string, { got: number; all: number }>> {
  const db = supabaseAdmin();
  const { data } = await db.from("hb_meds").select(MED_COLS).eq("subject", subject).eq("active", true).lte("start_date", to);
  const meds = ((data ?? []) as MedRow[]).filter((m) => !m.prn && (!m.end_date || m.end_date >= from));
  if (!meds.length) return {};
  const { data: logs } = await db.from("hb_med_logs").select("med_id, day, slot").in("med_id", meds.map((m) => m.id)).gte("day", from).lte("day", to).limit(1000);
  const took = new Set(((logs ?? []) as { med_id: string; day: string; slot: string }[]).map((l) => `${l.med_id}|${l.day}|${l.slot}`));
  const out: Record<string, { got: number; all: number }> = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const due = meds.filter((m) => medDueOn(m, d)).flatMap((m) => m.times.filter(isTime).map((t) => `${m.id}|${d}|${t}`));
    if (due.length) out[d] = { got: due.filter((x) => took.has(x)).length, all: due.length };
  }
  return out;
}

export async function addVital(userId: string, b: Record<string, unknown>, now = Date.now()) {
  const p = await personFor(userId, b.subject);
  const at = typeof b.at === "string" && !Number.isNaN(Date.parse(b.at)) && Date.parse(b.at) <= now + 60_000 ? new Date(b.at).toISOString() : new Date(now).toISOString();
  const row: Record<string, unknown> = { subject: p.subject, source: "self", created_by: userId, measured_at: at };
  if (b.kind === "sugar") {
    const err = checkSugar(b.glucose);
    if (err) throw new HbError(err);
    Object.assign(row, { kind: "sugar", glucose: Number(b.glucose), meal: b.meal === "after" ? "after" : "before" });
  } else {
    const err = checkBp(b.sys, b.dia, b.pulse);
    if (err) throw new HbError(err);
    Object.assign(row, { kind: "bp", sys: Number(b.sys), dia: Number(b.dia), pulse: b.pulse === null || b.pulse === undefined || b.pulse === "" ? null : Number(b.pulse) });
  }
  const { error } = await supabaseAdmin().from("hb_vitals").insert(row);
  if (error) throw new HbError("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
  return vitalsData(userId, p.subject, row.kind, now, b.range);
}

/** ลบค่าที่บันทึกเองเท่านั้น (ค่าที่วัดที่คลินิกลบไม่ได้) */
export async function deleteVital(userId: string, b: Record<string, unknown>) {
  if (!isId(b.id)) throw new HbError("ไม่พบรายการนี้", 404);
  const { data } = await supabaseAdmin().from("hb_vitals").select("id, subject, kind, source").eq("id", b.id).maybeSingle();
  const v = data as { id: string; subject: string; kind: string; source: string } | null;
  if (!v) throw new HbError("ไม่พบรายการนี้", 404);
  await personFor(userId, v.subject);
  if (v.source !== "self") throw new HbError("ค่าที่วัดที่คลินิกลบไม่ได้", 403);
  await supabaseAdmin().from("hb_vitals").delete().eq("id", v.id);
  return vitalsData(userId, v.subject, v.kind, Date.now(), b.range);
}

// ---------------------------------------------------------------------------
// วัคซีน
// ---------------------------------------------------------------------------
export async function vaccinesData(userId: string, subject: unknown, now = Date.now()) {
  const p = await personFor(userId, subject);
  const { data } = await supabaseAdmin().from("hb_vaccines").select(VAX_COLS).eq("subject", p.subject).order("given_on", { ascending: true }).limit(300);
  const list = (await withSeries(((data ?? []) as Parameters<typeof viewVax>[0][]).map(viewVax), p.hn)).sort((a, b) => a.givenOn.localeCompare(b.givenOn) || a.doseNo - b.doseNo);
  const groups = new Map<string, VaccineView[]>();
  for (const v of list) (groups.get(v.name) ?? groups.set(v.name, []).get(v.name)!).push(v);
  return {
    subject: p.subject, today: bangkokToday(now), next: nextDose(list, bangkokToday(now)),
    groups: [...groups].map(([name, doses]) => ({ name, doses })).sort((a, b) => b.doses.at(-1)!.givenOn.localeCompare(a.doses.at(-1)!.givenOn)),
  };
}

export async function addVaccine(userId: string, b: Record<string, unknown>) {
  const p = await personFor(userId, b.subject);
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  if (!name) throw new HbError("กรอกชื่อวัคซีน");
  if (!isDate(b.givenOn)) throw new HbError("เลือกวันที่ฉีด");
  const doseNo = Math.min(20, Math.max(1, Number(b.doseNo) || 1));
  const total = Number(b.doseTotal) >= doseNo ? Math.min(20, Number(b.doseTotal)) : null;
  const next = isDate(b.nextDue) && b.nextDue > b.givenOn ? b.nextDue : null;
  const place = typeof b.place === "string" ? b.place.trim().slice(0, 80) || null : null;
  await supabaseAdmin().from("hb_vaccines").insert({ subject: p.subject, name, dose_no: doseNo, dose_total: total, given_on: b.givenOn, next_due: next, place, source: "self", created_by: userId });
  return vaccinesData(userId, p.subject);
}

// ---------------------------------------------------------------------------
// ประวัติ: มาคลินิก + ผลแล็บที่ส่งแล้ว + วัคซีน (ทีละ 20 รายการ ย้อนหลังด้วย before)
// ---------------------------------------------------------------------------
export type HistoryKind = "all" | "visit" | "lab" | "vaccine";
export interface HistoryItem { kind: "visit" | "lab" | "ekg" | "vaccine"; id: string; date: string; title: string; sub: string; flag: string | null }

const PAGE = 20;
export async function historyData(userId: string, subject: unknown, kind: unknown = "all", before?: unknown, now = Date.now()) {
  const p = await personFor(userId, subject);
  const k: HistoryKind = kind === "visit" || kind === "lab" || kind === "vaccine" ? kind : "all";
  const cut = isDate(before) ? before : null;
  const db = supabaseAdmin();
  const hn = p.hn ? hnVariants(p.hn) : null;
  const want = (x: HistoryKind) => k === "all" || k === x;
  const visitQ = hn && want("visit")
    ? (() => { let q = db.from("his_visit_cache").select("vn, visit_date, doctor_name, diagnosis").in("hn", hn); if (cut) q = q.lt("visit_date", cut); return q.order("visit_date", { ascending: false }).limit(PAGE); })()
    : Promise.resolve({ data: [] });
  const labQ = p.hn && want("lab")
    ? (() => { let q = db.from("lab_results").select("id, order_datetime, notified_at, doctor_hold, doctor_released_at").eq("patient_id", p.hn).not("pdf_path", "is", null); if (cut) q = q.lt("order_datetime", cut); return q.order("order_datetime", { ascending: false }).limit(PAGE); })()
    : Promise.resolve({ data: [] });
  const vaxQ = want("vaccine")
    ? (() => { let q = db.from("hb_vaccines").select("id, name, dose_no, given_on, place").eq("subject", p.subject); if (cut) q = q.lt("given_on", cut); return q.order("given_on", { ascending: false }).limit(PAGE); })()
    : Promise.resolve({ data: [] });
  // EKG ที่ส่งให้คนไข้แล้ว อยู่ในกลุ่มผลแล็บ
  const ekgQ = p.hn && want("lab") ? patientEkgList(p.hn, { before: cut, limit: PAGE }).catch(() => []) : Promise.resolve([]);
  const [{ data: visits }, { data: labs }, { data: vaxBook }, ekgs] = await Promise.all([visitQ, labQ, vaxQ, ekgQ]);
  // เข็มจากนัดชุดวัคซีนรวมในประวัติด้วย (วันเดียวกับที่บันทึกในสมุดนับครั้งเดียว)
  const bookVax = (vaxBook ?? []) as { id: string; name: string; dose_no: number; given_on: string; place: string | null }[];
  const apptVax = want("vaccine") && p.hn ? numberDoses(await clinicVaccineRows(p.hn).catch(() => []))
    .filter((a) => (!cut || a.givenOn < cut) && !bookVax.some((b) => b.given_on === a.givenOn)) : [];
  for (const b of bookVax) b.name = vaccineGroupOf(b.name, b.name);
  const vax = [...bookVax, ...apptVax.map((a) => ({ id: a.id, name: a.name, dose_no: a.doseNo, given_on: a.givenOn, place: a.place }))];
  const vrows = (visits ?? []) as { vn: string; visit_date: string; doctor_name: string | null; diagnosis: string | null }[];
  // จำนวนยาต่อ VN = ยาที่เจ้าหน้าที่ติ๊กเข้าสมุดแล้วเท่านั้น (ยาใน iService บางรายการไม่ได้จ่ายจริง เช่น ใบรับรองแพทย์) · query เดียว
  const drugCount = new Map<string, number>();
  if (vrows.length) {
    const { data: d } = await db.from("hb_meds").select("vn").eq("subject", p.subject).eq("source", "clinic").in("vn", vrows.map((v) => v.vn));
    for (const x of (d ?? []) as { vn: string }[]) drugCount.set(x.vn, (drugCount.get(x.vn) ?? 0) + 1);
  }
  const items: HistoryItem[] = [
    ...vrows.map((v) => ({ kind: "visit" as const, id: v.vn, date: v.visit_date, title: "ตรวจรักษา", sub: [v.doctor_name, drugCount.get(v.vn) ? `ยา ${drugCount.get(v.vn)} รายการ` : null].filter(Boolean).join(" "), flag: null })),
    ...((labs ?? []) as { id: string; order_datetime: string | null; doctor_hold?: boolean; doctor_released_at?: string | null }[]).filter((l) => l.order_datetime).map((l) => ({ kind: "lab" as const, id: l.id, date: l.order_datetime!.slice(0, 10), title: "ผลตรวจเลือด", sub: l.doctor_hold && !l.doctor_released_at ? "ผลออกแล้ว กรุณามาพบแพทย์" : "Bangkok Medical Lab", flag: null })),
    ...ekgs.map((e) => ({ kind: "ekg" as const, id: e.id, date: e.date, title: "ผล EKG", sub: e.reading === "see_doctor" ? "ควรพบแพทย์" : "ปกติ", flag: null })),
    ...((vax ?? []) as { id: string; name: string; dose_no: number; given_on: string; place: string | null }[]).map((v) => ({ kind: "vaccine" as const, id: v.id, date: v.given_on, title: `วัคซีน${v.name} เข็ม ${v.dose_no}`, sub: v.place ?? "", flag: null })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, PAGE);
  const nextBefore = items.length === PAGE ? items[PAGE - 1].date : null;
  return { subject: p.subject, kind: k, items, nextBefore, appointment: cut ? null : await nextAppointment(p.hn, now) };
}

async function nextAppointment(hn: string | null, now: number) {
  if (!hn) return null;
  const { data } = await supabaseAdmin().from("appointments").select(APPT_COLS)
    .in("hn", hnVariants(hn)).in("status", OPEN_APPT).gte("appoint_date", bangkokToday(now))
    .order("appoint_date", { ascending: true }).limit(1);
  const a = ((data ?? []) as ApptRow[])[0];
  return a ? { date: a.appoint_date, time: apptTime(a), purpose: apptPurpose(a) } : null;
}

// ---------------------------------------------------------------------------
// นัดหมาย: นัดที่ยังไม่ถึงของทุกคนในบัญชี (ตาม HN ที่ผูก + นัดที่ส่งถึงแชทของบัญชีนี้)
// ---------------------------------------------------------------------------
const OPEN_APPT = ["scheduled", "confirmed", "reschedule_requested"];
const APPT_COLS = "id, hn, patient_name, appoint_date, time_mode, time_start, time_end, purpose_text, series_label, instructions, status, reschedule_request";
interface ApptRow { id: string; hn: string | null; patient_name: string; appoint_date: string; time_mode: string; time_start: string; time_end: string | null; purpose_text: string | null; series_label: string | null; instructions: string | null; status: string; reschedule_request: { date: string; time_start: string; time_end: string } | null }
const hhmm = (t: string | null) => (t ?? "").slice(0, 5);
const apptTime = (a: Pick<ApptRow, "time_mode" | "time_start" | "time_end">) => (a.time_mode === "slot" && a.time_end ? `${hhmm(a.time_start)}–${hhmm(a.time_end)}` : hhmm(a.time_start));
const apptPurpose = (a: Pick<ApptRow, "purpose_text" | "series_label">) => a.purpose_text?.trim() || a.series_label?.trim() || "นัดตรวจ";
export interface ApptView { id: string; who: string; hn: string | null; purpose: string; date: string; time: string; instructions: string | null; status: "scheduled" | "confirmed" | "reschedule_requested"; request: { date: string; time: string } | null }

async function openAppointments(people: Person[], convIds: string[], now: number): Promise<ApptView[]> {
  const db = supabaseAdmin();
  const today = bangkokToday(now);
  const hns = people.flatMap((p) => (p.hn ? hnVariants(p.hn) : []));
  const [byHn, byConv, { data: rec }] = await Promise.all([
    hns.length ? db.from("appointments").select(APPT_COLS).in("hn", hns).in("status", OPEN_APPT).gte("appoint_date", today).limit(50) : Promise.resolve({ data: [] }),
    convIds.length ? db.from("appointments").select(APPT_COLS).in("conversation_id", convIds).in("status", OPEN_APPT).gte("appoint_date", today).limit(50) : Promise.resolve({ data: [] }),
    convIds.length ? db.from("appointment_recipients").select("appointment_id").in("conversation_id", convIds) : Promise.resolve({ data: [] }),
  ]);
  const recIds = ((rec ?? []) as { appointment_id: string }[]).map((r) => r.appointment_id);
  const { data: byRec } = recIds.length ? await db.from("appointments").select(APPT_COLS).in("id", recIds).in("status", OPEN_APPT).gte("appoint_date", today) : { data: [] };
  const seen = new Map<string, ApptRow>();
  for (const a of [...((byHn.data ?? []) as ApptRow[]), ...((byConv.data ?? []) as ApptRow[]), ...((byRec ?? []) as ApptRow[])]) seen.set(a.id, a);
  return [...seen.values()]
    .sort((a, b) => a.appoint_date.localeCompare(b.appoint_date) || a.time_start.localeCompare(b.time_start))
    .map((a) => ({
      id: a.id, who: a.patient_name, hn: normalizeHn(a.hn), purpose: apptPurpose(a), date: a.appoint_date, time: apptTime(a), instructions: a.instructions?.trim() || null,
      status: a.status as ApptView["status"],
      request: a.status === "reschedule_requested" && a.reschedule_request ? { date: a.reschedule_request.date, time: `${hhmm(a.reschedule_request.time_start)}–${hhmm(a.reschedule_request.time_end)}` } : null,
    }));
}

export async function appointmentsData(userId: string, now = Date.now()) {
  const { people, convIds } = await lineAccount(userId);
  const [appointments, requests] = await Promise.all([openAppointments(people, convIds, now), pendingBookingRequests(convIds, now)]);
  return { today: bangkokToday(now), appointments, requests, multi: people.length > 1 };
}

// ---------------------------------------------------------------------------
// นัดใหม่จากสมุด: คนไข้เลือกเรื่อง วัน เวลา → คำขอใน bookings (คิว "ยืนยันนัด" เดียวกับนัดที่ AI รับในแชท)
// เจ้าหน้าที่ยืนยันก่อนจึงเป็นนัดจริง · คำขอที่รออยู่ 1 รายการต่อคน (ส่งใหม่ = แก้อันเดิม)
// ---------------------------------------------------------------------------
// วันและช่วงเวลา = ช่วงของคลินิก (ตั้งค่า → นัดหมาย) แบบเดียวกับหน้าขอเลื่อน: ตั้งแต่พรุ่งนี้ 14 วันเปิด ข้ามวันหยุดพิเศษ
const BOOK_DAYS = 14;
const bookingDays = (today: string, sch: ClinicSchedule) =>
  rescheduleDays(today, "", sch, BOOK_DAYS).map((date) => ({ date, slots: slotsForDate(date, sch).map((x) => ({ id: x.slot_id, label: x.label, start: x.start, end: x.end })) })).filter((d) => d.slots.length);
const scheduleFor = (today: string) => loadClinicSchedule(today, addDays(today, 60));
/** ชื่อเรื่องนัดที่หมายถึง "อื่นๆ" (อื่น, อื่น ๆ, อื่นๆ..., other) */
export const isOtherPurpose = (name: string) => /^(อื่น\s*ๆ?|other|others)[\s.…]*$/i.test(name.replace(/[()]/g, "").trim());
export interface BookingRequestView { id: string; who: string; purpose: string; date: string; time: string }
async function pendingBookingRequests(convIds: string[], now: number): Promise<BookingRequestView[]> {
  if (!convIds.length) return [];
  const today = bangkokToday(now);
  const { data } = await supabaseAdmin().from("bookings").select('id, service, "date", "time", name')
    .in("conversation_id", convIds).eq("status", "ai_confirmed").gte("date", today).order("date").limit(20);
  const rows = (data ?? []) as { id: string; service: string; date: string; time: string; name: string | null }[];
  if (!rows.length) return [];
  // คำขอจากกล่องนัดเก็บเวลาเริ่มของช่วง → แสดงเป็น "ช่วงเช้า 08:00–12:00" · นัดที่ AI รับในแชทเป็นเวลาตรง แสดงตามนั้น
  const sch = await scheduleFor(today);
  return rows.map((b) => {
    const t = String(b.time).slice(0, 5);
    const slot = slotsForDate(b.date, sch).find((x) => x.start === t);
    return { id: b.id, who: b.name?.trim() ?? "", purpose: b.service, date: b.date, time: slot ? `${slot.label} ${slot.start}–${slot.end}` : t };
  });
}

/** ตัวเลือกของกล่องนัดใหม่: นัดให้ใคร · เรื่องที่นัด (ตั้งค่า → นัดหมาย) · วันและเวลาที่คลินิกเปิด */
export async function newBookingOptions(userId: string, now = Date.now()) {
  const { people } = await lineAccount(userId);
  const today = bangkokToday(now);
  const [{ data: purposes }, sch] = await Promise.all([
    supabaseAdmin().from("appointment_purposes").select("id, name").eq("active", true).order("sort_order").order("name").limit(30),
    scheduleFor(today),
  ]);
  return {
    people: people.map((p) => ({ subject: p.subject, name: p.name })),
    // เรื่อง "อื่นๆ" ของคลินิกไม่ต้องแสดง: หน้าคนไข้มีปุ่ม "อื่นๆ" ที่พิมพ์เรื่องเองได้อยู่แล้ว
    purposes: ((purposes ?? []) as { id: string; name: string }[]).map((x) => ({ id: x.id, name: x.name.trim() })).filter((x) => x.name && !isOtherPurpose(x.name)),
    days: bookingDays(today, sch),
  };
}

export async function requestNewBooking(userId: string, b: Record<string, unknown>, now = Date.now()) {
  const { people, convIds } = await lineAccount(userId);
  const p = people.find((x) => x.subject === b.subject);
  if (!p) throw new HbError("ไม่พบคนที่จะนัด", 404);
  if (!convIds.length) throw new HbError("เปิดแชทของคลินิกใน LINE ก่อน แล้วลองใหม่", 409);
  const db = supabaseAdmin();
  let purpose = "";
  if (b.purposeId === "other") {
    purpose = typeof b.other === "string" ? b.other.replace(/\s+/g, " ").trim() : "";
    if (!purpose || purpose.length > 60) throw new HbError("พิมพ์เรื่องที่ต้องการนัด (ไม่เกิน 60 ตัวอักษร)");
  } else {
    if (!isId(b.purposeId)) throw new HbError("เลือกเรื่องที่ต้องการนัด");
    const { data } = await db.from("appointment_purposes").select("name").eq("id", b.purposeId).eq("active", true).maybeSingle();
    purpose = (data as { name: string } | null)?.name?.trim() ?? "";
    if (!purpose) throw new HbError("เลือกเรื่องที่ต้องการนัด");
  }
  const today = bangkokToday(now);
  const day = typeof b.date === "string" ? bookingDays(today, await scheduleFor(today)).find((d) => d.date === b.date) : undefined;
  const slot = day?.slots.find((x) => x.id === b.slotId);
  if (!day || !slot) throw new HbError("เลือกวันเวลานี้ไม่ได้ (คลินิกปิดหรือเต็มแล้ว) กรุณาเลือกใหม่", 400);
  const date = day.date, time = slot.start;
  // แชทที่ผูก HN ของคนนี้ก่อน · ไม่มี = แชทแรกของบัญชี
  let conv = convIds[0];
  if (p.hn) {
    const { data: links } = await db.from("patient_links").select("conversation_id").in("hn", hnVariants(p.hn)).in("conversation_id", convIds).limit(1);
    conv = ((links ?? []) as { conversation_id: string }[])[0]?.conversation_id ?? conv;
  }
  const at = new Date(now).toISOString();
  const { data: mine } = await db.from("bookings").select("id, conversation_id").in("conversation_id", convIds)
    .eq("status", "ai_confirmed").eq("name", p.name).gte("date", bangkokToday(now)).limit(1);
  const existing = ((mine ?? []) as { id: string; conversation_id: string }[])[0];
  if (existing) {
    await db.from("bookings").update({ service: purpose, date, time, updated_at: at }).eq("id", existing.id);
    conv = existing.conversation_id;
  } else {
    const { error } = await db.from("bookings").insert({ conversation_id: conv, service: purpose, date, time, name: p.name, status: "ai_confirmed", created_at: at, updated_at: at });
    if (error) throw error;
  }
  const when = `วัน${thaiWeekday(date)}ที่ ${thaiDate(date)} ${slot.label} ${slot.start}–${slot.end} น.`;
  const who = `${p.name}${p.hn ? ` HN ${shortHn(p.hn)}` : ""}`;
  const text = `คนไข้${existing ? "แก้คำขอนัด" : "ขอนัด"}ผ่านสมุดสุขภาพ: ${purpose} · ${who} · ${when} — รอเจ้าหน้าที่ลงนัด`;
  await db.from("messages").insert({ conversation_id: conv, direction: "in", sender_type: "system", language: "th", external_id: null, body: text });
  await db.from("conversations").update({ last_message_at: at, last_message_preview: text.slice(0, 120) }).eq("id", conv);
  return appointmentsData(userId, now);
}

/** คนไข้ยกเลิกคำขอนัดที่ยังรอคลินิกยืนยัน (เฉพาะของบัญชีนี้) */
export async function cancelBookingRequest(userId: string, id: unknown, now = Date.now()) {
  if (!isId(id)) throw new HbError("ไม่พบคำขอนี้", 404);
  const { convIds } = await lineAccount(userId);
  const db = supabaseAdmin();
  const { data } = await db.from("bookings").select("id, conversation_id, service, name").eq("id", id).eq("status", "ai_confirmed").maybeSingle();
  const r = data as { id: string; conversation_id: string; service: string; name: string | null } | null;
  if (!r || !convIds.includes(r.conversation_id)) throw new HbError("ไม่พบคำขอนี้", 404);
  const at = new Date(now).toISOString();
  await db.from("bookings").update({ status: "cancelled", updated_at: at }).eq("id", r.id);
  await db.from("messages").insert({ conversation_id: r.conversation_id, direction: "in", sender_type: "system", language: "th", external_id: null, body: `คนไข้ยกเลิกคำขอนัดผ่านสมุดสุขภาพ: ${r.service}${r.name ? ` · ${r.name}` : ""}` });
  return appointmentsData(userId, now);
}

function apptError(e: unknown): never {
  if (e instanceof LiffAppointmentError) throw new HbError(e.message, e.status);
  throw e;
}
export async function confirmAppointment(userId: string, id: unknown, now = Date.now()) {
  if (!isId(id)) throw new HbError("ไม่พบนัดนี้", 404);
  const { convIds } = await lineAccount(userId);
  await liffConfirmAppointment(id, convIds, now).catch(apptError);
  return appointmentsData(userId, now);
}
export async function rescheduleOptions(userId: string, id: unknown, now = Date.now()) {
  if (!isId(id)) throw new HbError("ไม่พบนัดนี้", 404);
  const { convIds } = await lineAccount(userId);
  return liffRescheduleOptions(id, convIds, now).catch(apptError);
}
export async function requestReschedule(userId: string, b: Record<string, unknown>, now = Date.now()) {
  if (!isId(b.id)) throw new HbError("ไม่พบนัดนี้", 404);
  const { convIds } = await lineAccount(userId);
  await liffRequestReschedule(b.id, convIds, { date: b.date, slotId: b.slotId, call: b.call }, now).catch(apptError);
  return appointmentsData(userId, now);
}

/** รายละเอียดการมาตรวจ 1 ครั้ง · VN ต้องเป็นของ HN นี้ */
export async function visitData(userId: string, subject: unknown, vn: unknown, now = Date.now()) {
  const p = await personFor(userId, subject);
  if (!p.hn || typeof vn !== "string" || !/^\d{6,20}$/.test(vn)) throw new HbError("ไม่พบการตรวจนี้", 404);
  const db = supabaseAdmin();
  const { data } = await db.from("his_visit_cache").select("vn, hn, visit_date, visit_time, doctor_name, diagnosis, bw, bmi, temp").eq("vn", vn).maybeSingle();
  const v = data as { vn: string; hn: string; visit_date: string; visit_time: string | null; doctor_name: string | null; diagnosis: string | null; bw: number | null; bmi: number | null; temp: number | null } | null;
  if (!v || !hnVariants(p.hn).includes(v.hn)) throw new HbError("ไม่พบการตรวจนี้", 404);
  const [{ data: drugs }, { data: labs }, { data: clinicBp }, ekgs] = await Promise.all([
    // ยาที่ได้รับ = ยาที่เจ้าหน้าที่ติ๊กเข้าสมุดจาก visit นี้ (ไม่ใช้รายการยาดิบของ iService)
    db.from("hb_meds").select("id, name, dose, times, meal").eq("subject", p.subject).eq("source", "clinic").eq("vn", vn).order("name"),
    db.from("lab_results").select("id, order_datetime").eq("patient_id", p.hn).not("pdf_path", "is", null).gte("order_datetime", v.visit_date).lt("order_datetime", nextDay(v.visit_date)).limit(3),
    db.from("hb_vitals").select("sys, dia").eq("vn", vn).eq("kind", "bp").limit(1),
    patientEkgList(p.hn, { from: v.visit_date, to: nextDay(v.visit_date), limit: 3 }).catch(() => []),
  ]);
  const bp = ((clinicBp ?? []) as { sys: number; dia: number }[])[0];
  return {
    vn: v.vn, date: v.visit_date, time: (v.visit_time ?? "").slice(0, 5) || null, doctor: v.doctor_name, diagnosis: v.diagnosis,
    bp: bp ? `${bp.sys}/${bp.dia}` : null,
    weight: v.bw != null ? Number(v.bw) : null, bmi: v.bmi != null ? Number(v.bmi) : v.bw != null ? bmiFrom(Number(v.bw), (await bodyOf(p.subject, p.hn)).heightCm) : null, temp: v.temp != null ? Number(v.temp) : null,
    drugs: ((drugs ?? []) as { id: string; name: string; dose: string | null; times: string[]; meal: "before" | "after" | null }[]).map((d) => ({ id: d.id, name: d.name, usage: [d.dose, d.times?.length ? `วันละ ${d.times.length} ครั้ง` : null, mealText(d.meal)].filter(Boolean).join(" ") })),
    labs: ((labs ?? []) as { id: string; order_datetime: string }[]).map((l) => ({ id: l.id, date: l.order_datetime.slice(0, 10) })),
    ekgs: ekgs.map((e) => ({ id: e.id, date: e.date })),
    appointment: await nextAppointment(p.hn, now),
  };
}
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);

/** ผลแล็บ 1 รายการ + ค่าที่อ่านจาก PDF (เฉพาะที่ขึ้นสมุดแล้ว) · ผลที่มีไฟล์ของ HN นี้ */
/** การ์ดผลแล็บ (?lab=): ผลนี้เป็นของใครในบัญชี LINE นี้ (ตัวเอง/คนในครอบครัว) · ไม่ใช่ = 404 */
/** ผลที่กำลังอ่านค่าอยู่ (เครื่องนี้) กันสั่งอ่านซ้ำตอนคนไข้กดรีเฟรช */
const READING = new Set<string>();

export async function labOwner(userId: string, id: unknown): Promise<{ subject: string }> {
  if (!isId(id)) throw new HbError("ไม่พบผลนี้", 404);
  const { data } = await supabaseAdmin().from("lab_results").select("patient_id, pdf_path").eq("id", id).maybeSingle();
  const r = data as { patient_id: string | null; pdf_path: string | null } | null;
  const p = r?.patient_id && r.pdf_path ? (await peopleOf(userId)).find((x) => x.hn && x.hn === r.patient_id) : null;
  if (!p) throw new HbError("ไม่พบผลนี้", 404);
  return { subject: p.subject };
}

/** การ์ดผล EKG (?ekg=): ของใครในบัญชี LINE นี้ */
export async function ekgOwner(userId: string, id: unknown): Promise<{ subject: string }> {
  const hn = await sentEkgHn(id);
  const p = hn ? (await peopleOf(userId)).find((x) => x.hn === hn) : null;
  if (!p) throw new HbError("ไม่พบผลนี้", 404);
  return { subject: p.subject };
}
export async function ekgData(userId: string, subject: unknown, id: unknown) {
  const p = await personFor(userId, subject);
  const r = p.hn ? await patientEkg(p.hn, id) : null;
  if (!r) throw new HbError("ไม่พบผลนี้", 404);
  return r;
}
export async function ekgFile(userId: string, subject: unknown, id: unknown) {
  const p = await personFor(userId, subject);
  const url = p.hn ? await patientEkgUrl(p.hn, id) : null;
  if (!url) throw new HbError("ไม่พบผลนี้", 404);
  return { url };
}

/** บันทึกว่าบัญชี LINE นี้เปิดสมุดของคนนี้ล่าสุดเมื่อไร (ล้มเหลวไม่กระทบคนไข้) */
export async function markOpened(userId: string, subject: string, now = Date.now()) {
  const { error } = await supabaseAdmin().from("hb_opens").upsert({ line_user_id: userId, subject, opened_at: new Date(now).toISOString() }, { onConflict: "line_user_id,subject" });
  if (error) console.error("hb open log failed", error.message);
}

/** คนไข้เปิดดูผลในสมุด: นับเป็นการเปิดดูผลแล็บ เหมือนหน้าผลแล็บแบบเดิม + จำว่าเปิดในสมุด */
async function markLabViewed(id: string, now = Date.now()) {
  const db = supabaseAdmin();
  const { data } = await db.from("lab_results").select("view_count, first_viewed_at").eq("id", id).maybeSingle();
  const r = data as { view_count: number | null; first_viewed_at: string | null } | null;
  if (!r) return;
  const at = new Date(now).toISOString();
  const { error } = await db.from("lab_results").update({ view_count: (r.view_count ?? 0) + 1, first_viewed_at: r.first_viewed_at ?? at, last_viewed_at: at, viewed_in_book_at: at }).eq("id", id);
  if (error) console.error("lab view log failed", error.message);
}

export async function labData(userId: string, subject: unknown, id: unknown, poll = false) {
  const p = await personFor(userId, subject);
  if (!p.hn || !isId(id)) throw new HbError("ไม่พบผลนี้", 404);
  const { data } = await supabaseAdmin().from("lab_results").select("id, patient_id, order_datetime, notified_at, pdf_path, created_at, doctor_hold, doctor_released_at, values_status, values_version, pdf_version, version_number").eq("id", id).maybeSingle();
  const r = data as { id: string; patient_id: string | null; order_datetime: string | null; notified_at: string | null; pdf_path: string | null; created_at: string; doctor_hold?: boolean; doctor_released_at?: string | null; values_status: string | null; values_version: number | null; pdf_version: number | null; version_number: number } | null;
  if (!r || r.patient_id !== p.hn || !r.pdf_path) throw new HbError("ไม่พบผลนี้", 404);
  // เปิดหน้าผล (ไม่นับตอนถามซ้ำระหว่างอ่านค่า)
  if (!poll) after(() => markLabViewed(r.id).catch((e) => console.error("lab view log failed", e instanceof Error ? e.message : e)));
  const head = { id: r.id, orderDate: r.order_datetime?.slice(0, 10) ?? null, resultDate: (r.notified_at ?? r.created_at).slice(0, 10), lab: "Bangkok Medical Lab" };
  // ยังไม่ได้อ่านค่าฉบับนี้: อ่านตอนคนไข้เปิดดู (ประหยัดค่า AI) · ระหว่างอ่านยังไม่แสดงค่า/PDF จนรู้ว่าพบโรคไหม
  const unread = r.values_status !== "failed" && (r.values_status == null || (r.values_version ?? 0) < (r.pdf_version ?? r.version_number));
  if (unread) {
    if (!READING.has(r.id)) {
      READING.add(r.id);
      after(() => extractLabValues(r.id).catch((e) => console.error("lab read on view failed", e instanceof Error ? e.message : e)).finally(() => READING.delete(r.id)));
    }
    return { ...head, values: [], held: false, reading: true, advice: [] };
  }
  // พบโรค: ไม่ส่งค่าใด ๆ จนแพทย์แจ้งผล
  if (r.doctor_hold && !r.doctor_released_at) return { ...head, values: [], held: true, advice: [] };
  const values = await patientLabValues(r.id, p.hn, r.order_datetime?.slice(0, 10) ?? null);
  return { ...head, values, held: false, advice: labAdvice(values.map((v) => ({ name: v.name, value_text: v.text, value_num: Number.isFinite(Number(v.text)) ? Number(v.text) : null, flag: null, ref_text: v.ref || null }))) };
}

const ADVICE_REQUEST: Record<string, string> = { hbv: "ขอนัดฉีดวัคซีนไวรัสตับอักเสบบี", hav: "ขอนัดฉีดวัคซีนไวรัสตับอักเสบเอ", doctor: "ขอนัดพบแพทย์เพื่อฟังผลแล็บ" };
/** ปุ่มในหน้าผลแล็บ (ขอนัดฉีดวัคซีน / นัดพบแพทย์): แจ้งเข้าแชทของคนไข้ให้เจ้าหน้าที่ลงนัด */
export async function labAdviceRequest(userId: string, subject: unknown, id: unknown, kind: unknown) {
  const p = await personFor(userId, subject);
  const what = typeof kind === "string" ? ADVICE_REQUEST[kind] : undefined;
  if (!p.hn || !isId(id) || !what) throw new HbError("ไม่พบผลนี้", 404);
  const db = supabaseAdmin();
  const { data: lab } = await db.from("lab_results").select("id, patient_id").eq("id", id).maybeSingle();
  if (!lab || (lab as { patient_id: string | null }).patient_id !== p.hn) throw new HbError("ไม่พบผลนี้", 404);
  const { data: contacts } = await db.from("contacts").select("id").eq("external_id", userId);
  const ids = ((contacts ?? []) as { id: string }[]).map((c) => c.id);
  const { data: conv } = ids.length ? await db.from("conversations").select("id").in("contact_id", ids).order("last_message_at", { ascending: false }).limit(1).maybeSingle() : { data: null };
  if (!conv) throw new HbError("เปิดแชทของคลินิกใน LINE ก่อน แล้วลองใหม่อีกครั้ง", 409);
  const at = new Date().toISOString();
  const body = `${what} (${p.name ?? "คนไข้"} · HN ${p.hn.replace(/^0+/, "")}) — จากคำแนะนำในผลแล็บ รอเจ้าหน้าที่ลงนัด`;
  const cid = (conv as { id: string }).id;
  await db.from("messages").insert({ conversation_id: cid, direction: "in", sender_type: "system", language: "th", external_id: null, body });
  await db.from("conversations").update({ last_message_at: at, last_message_preview: body.slice(0, 120) }).eq("id", cid);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// แต้มสุขภาพ (คนไข้ที่มี HN)
// ---------------------------------------------------------------------------
const pointsErr = (e: unknown): never => { if (e instanceof PointsError) throw new HbError(e.message, e.status); throw e; };
export async function pointsData(userId: string, subject: unknown, now = Date.now()) {
  const p = await personFor(userId, subject);
  return pointsView(p.subject, now).catch(pointsErr);
}
export async function redeemReward(userId: string, b: Record<string, unknown>, now = Date.now()) {
  const p = await personFor(userId, b.subject);
  return redeemPoints(p.subject, b.rewardId, now).catch(pointsErr);
}
export async function cancelRedeem(userId: string, b: Record<string, unknown>) {
  const p = await personFor(userId, b.subject);
  const view = await pointsView(p.subject);
  if (!view.codes.some((c) => c.code === b.code)) throw new HbError("ไม่พบรหัสนี้", 404);
  return cancelPointsCode(b.code).catch(pointsErr);
}
