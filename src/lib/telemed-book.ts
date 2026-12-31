import { bangkokToday } from "./appointment-rules";
import { thresholds } from "./health-book-store";
import { bpLevel, levelLabel, levelRank, subjectOfHn, sugarLevel, type AnyLevel, type VitalLevel } from "./health-book-rules";
import { usageText, type Meal } from "./health-book-staff-rules";
import { patientLabValues } from "./lab-values-store";
import { hnVariants, normalizeHn } from "./patient-link-store";
import { supabaseAdmin } from "./supabase/admin";
import { visitHistoryOfHn } from "./visit-history";
import { hisVaccineRows, joinClinicRows, mergeVaccines, numberDoses, vaccineGroupOf, vaccineSeriesOf } from "./vaccine-series";

/**
 * สมุดสุขภาพสำหรับแพทย์ใน HappiWell Telemed · อ่านอย่างเดียว ไม่บันทึกอะไร (ไม่เรียก patientBook ที่ลงยา/วัคซีนให้เอง)
 * telemed เป็นคนตรวจว่าแพทย์มีนัดกับคนไข้คนนี้ก่อนเรียก · ฝั่งนี้ตรวจรหัสลับร่วม
 */
const VITALS = 10, LABS = 3, VISITS = 10;

export interface TelemedBook {
  hn: string;
  /** ชื่อของ HN นี้ในคลินิก: telemed ใช้เทียบว่าผูก HN ถูกคน */
  name: string | null;
  bp: { at: string; sys: number; dia: number; pulse: number | null; source: string; level: VitalLevel; label: string }[];
  sugar: { at: string; value: number; meal: Meal; source: string; level: VitalLevel; label: string }[];
  meds: { name: string; usage: string; start: string; end: string | null; self: boolean }[];
  labs: { id: string; date: string | null; status: "done" | "wait"; told: boolean; hold: boolean; values: { name: string; text: string; unit: string; ref: string; level: AnyLevel; prev: { date: string; text: string }[] }[] }[];
  /** ประวัติตรวจที่คลินิก ล่าสุดก่อน · total = จำนวนครั้งทั้งหมด */
  visits: { total: number; list: { date: string; time: string | null; doctor: string | null; diagnosis: string | null; drugs: { name: string; qty: number | null; unit: string | null; usage: string | null }[] }[] };
  vaccines: { name: string; doseNo: number; doseTotal: number | null; givenOn: string; nextDue: string | null; self: boolean }[];
}

interface Vital { kind: "bp" | "sugar"; sys: number | null; dia: number | null; pulse: number | null; glucose: number | null; meal: Meal; measured_at: string; source: "self" | "clinic" | "cgm" }
interface Med { name: string; dose: string | null; times: string[] | null; meal: Meal; method: string | null; note: string | null; prn: boolean | null; alt_day: boolean | null; start_date: string; end_date: string | null; source: "clinic" | "self" }
interface Vax { id: string; name: string; dose_no: number; dose_total: number | null; given_on: string; next_due: string | null; place: string | null; source: "clinic" | "self" }
interface Lab { id: string; patient_id: string; order_datetime: string | null; notified_at: string | null; first_viewed_at: string | null; values_status: string | null; doctor_hold: boolean | null; doctor_released_at: string | null }

const rowsOf = <T>(r: { data: unknown; error: { message: string } | null }): T[] => {
  // อ่านไม่ได้ต้องไม่กลายเป็น "ไม่มีข้อมูล" ให้แพทย์เห็น
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as T[];
};

export async function telemedBook(rawHn: unknown, now = Date.now()): Promise<TelemedBook | null> {
  const hn = normalizeHn(typeof rawHn === "string" ? rawHn : null);
  if (!hn) return null;
  const db = supabaseAdmin();
  const vars = hnVariants(hn), subject = subjectOfHn(hn), today = bangkokToday(now);
  const vital = (kind: "bp" | "sugar") => db.from("hb_vitals").select("kind, sys, dia, pulse, glucose, meal, measured_at, source").eq("subject", subject).eq("kind", kind).order("measured_at", { ascending: false }).limit(VITALS);
  const [t, bp, sugar, meds, vax, labs, own1, own2, series, hisVax, history] = await Promise.all([
    thresholds(), vital("bp"), vital("sugar"),
    db.from("hb_meds").select("name, dose, times, meal, method, note, prn, alt_day, start_date, end_date, source").eq("subject", subject).eq("active", true).order("created_at"),
    db.from("hb_vaccines").select("id, name, dose_no, dose_total, given_on, next_due, place, source").eq("subject", subject).order("given_on", { ascending: false }),
    db.from("lab_results").select("id, patient_id, order_datetime, notified_at, first_viewed_at, values_status, doctor_hold, doctor_released_at").in("patient_id", vars).not("pdf_path", "is", null).order("order_datetime", { ascending: false }).limit(LABS),
    db.from("patients").select("full_name").in("hn", vars).limit(1),
    db.from("his_patient_cache").select("full_name").in("hn", vars).limit(1),
    vaccineSeriesOf([hn]), hisVaccineRows(hn), visitHistoryOfHn(hn, VISITS, true),
  ]);
  const labRows = rowsOf<Lab>(labs);
  const values = await Promise.all(labRows.map((l) => (l.values_status === "done" ? patientLabValues(l.id, l.patient_id, l.order_datetime?.slice(0, 10) ?? null) : [])));
  const own = rowsOf<Vax>(vax).map((v) => ({ id: v.id, name: v.source === "clinic" ? vaccineGroupOf(v.name, v.name) : v.name, doseNo: v.dose_no, doseTotal: v.dose_total, givenOn: v.given_on, nextDue: v.next_due, place: v.place, source: v.source }));
  return {
    hn,
    name: [...rowsOf<{ full_name: string | null }>(own1), ...rowsOf<{ full_name: string | null }>(own2)].map((x) => x.full_name?.trim()).find(Boolean) || null,
    bp: rowsOf<Vital>(bp).filter((v) => v.sys != null && v.dia != null).map((v) => {
      const level = bpLevel(v.sys!, v.dia!, v.source, t);
      return { at: v.measured_at, sys: v.sys!, dia: v.dia!, pulse: v.pulse, source: v.source, level, label: levelLabel("bp", level) };
    }),
    sugar: rowsOf<Vital>(sugar).filter((v) => v.glucose != null).map((v) => {
      const level = sugarLevel(v.glucose!, v.meal, t);
      return { at: v.measured_at, value: v.glucose!, meal: v.meal, source: v.source, level, label: levelLabel("sugar", level) };
    }),
    meds: rowsOf<Med>(meds).filter((m) => !m.end_date || m.end_date >= today)
      .map((m) => ({ name: m.name.toUpperCase(), usage: usageText({ ...m, times: m.times ?? [] }), start: m.start_date, end: m.end_date, self: m.source === "self" })),
    labs: labRows.map((l, i) => {
      const hold = !!l.doctor_hold && !l.doctor_released_at;
      return {
        id: l.id, date: l.order_datetime?.slice(0, 10) ?? null, status: l.values_status === "done" ? "done" as const : "wait" as const,
        // พบโรคและแพทย์ยังไม่แจ้งผล = คนไข้ยังไม่รู้ แม้ได้ข้อความให้มาพบแพทย์แล้ว
        told: !hold && !!(l.notified_at || l.first_viewed_at), hold,
        // ผิดปกติขึ้นก่อน
        values: values[i].map((v) => ({ name: v.name, text: v.text, unit: v.unit, ref: v.ref, level: v.level as AnyLevel, prev: v.prev })).sort((a, b) => levelRank(b.level) - levelRank(a.level)),
      };
    }),
    visits: { total: history.total, list: history.visits.map((v) => ({ date: v.date, time: v.time, doctor: v.doctor, diagnosis: v.diagnosis, drugs: v.drugs.map((d) => ({ ...d, name: d.name.toUpperCase() })) })) },
    vaccines: numberDoses(mergeVaccines(own, joinClinicRows(series.get(hn.replace(/^0+/, "")) ?? [], hisVax)) as typeof own)
      .sort((a, b) => b.givenOn.localeCompare(a.givenOn) || b.doseNo - a.doseNo)
      .map((v) => ({ name: v.name, doseNo: v.doseNo, doseTotal: v.doseTotal, givenOn: v.givenOn, nextDue: v.nextDue, self: v.source === "self" })),
  };
}

/** ลิงก์เปิดสมุดสุขภาพใน LINE (คนไข้กดจากเทเลเมด) */
export const bookUrl = (liffId = process.env.NEXT_PUBLIC_LINE_HEALTH_LIFF_ID) => (liffId?.trim() ? `https://liff.line.me/${liffId.trim()}` : null);
