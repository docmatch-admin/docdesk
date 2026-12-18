// เชื่อมสมุดสุขภาพกับนัดชุดวัคซีน (ระบบนัด): เข็มที่ฉีดแล้ว + นัดเข็มถัดไป มาจากนัดชุดวัคซีนของ HN โดยตรง
// ไม่ต้องบันทึกซ้ำ · ระบบนัดเป็นตัวส่งเตือน LINE ตามเดิม
import { supabaseAdmin } from "./supabase/admin";
import { hnVariants } from "./patient-link-store";

export const CLINIC_PLACE = "แฮปปี้เวลล์ คลินิกเวชกรรม";
const OPEN = new Set(["scheduled", "confirmed", "reschedule_requested"]);
const VACCINE_WORD = /วัคซีน|vaccin/i;

export interface SeriesDose { apptId: string; seq: number; label: string; date: string; given: boolean; open: boolean }
export interface VaccineSeries { seriesId: string; name: string; total: number; doses: SeriesDose[]; next: SeriesDose | null }
/** แถวในรูปแบบวัคซีนของสมุด (เข็มที่ฉีดแล้ว) · id ขึ้นต้น appt: = มาจากนัด แก้ที่หน้านัดหมาย */
export interface SeriesVaxRow { id: string; name: string; doseNo: number; doseTotal: number | null; givenOn: string; nextDue: string | null; place: string | null; source: "clinic"; fromAppt: true }

type ApptRow = { id: string; hn: string | null; series_id: string; series_seq: number | null; series_label: string | null; appoint_date: string; status: string; series_done: boolean | null; purpose_text: string | null };

/** นัดชุดวัคซีนของ HN (หลาย HN ได้) · ชื่อวัคซีนจาก template ที่ตรงกับชื่อชุด ไม่ตรงใช้ชื่อชุด */
export async function vaccineSeriesOf(hns: string[]): Promise<Map<string, VaccineSeries[]>> {
  const out = new Map<string, VaccineSeries[]>();
  const vars = [...new Set(hns.flatMap(hnVariants))];
  if (!vars.length) return out;
  const db = supabaseAdmin();
  const { data } = await db.from("appointments").select("id, hn, series_id, series_seq, series_label, appoint_date, status, series_done, purpose_text")
    .in("hn", vars).not("series_id", "is", null).neq("status", "cancelled").order("series_seq").limit(2000);
  const rows = (data ?? []) as ApptRow[];
  if (!rows.length) return out;
  const ids = [...new Set(rows.map((r) => r.series_id))];
  const [{ data: ser }, { data: tpl }] = await Promise.all([
    db.from("appointment_series").select("id, title").in("id", ids),
    db.from("appointment_series_templates").select("name, vaccine, code").not("vaccine", "is", null),
  ]);
  const title = new Map(((ser ?? []) as { id: string; title: string | null }[]).map((s) => [s.id, s.title?.trim() ?? ""]));
  const tplOf = new Map(((tpl ?? []) as { name: string; vaccine: string; code: string | null }[]).map((t) => [t.name.trim(), t]));
  const bySeries = new Map<string, ApptRow[]>();
  for (const r of rows) (bySeries.get(r.series_id) ?? bySeries.set(r.series_id, []).get(r.series_id)!).push(r);
  for (const [sid, list] of bySeries) {
    const t = title.get(sid) ?? "";
    const tp = tplOf.get(t);
    if (!tp && !VACCINE_WORD.test(t) && !list.some((r) => VACCINE_WORD.test(r.purpose_text ?? ""))) continue;
    const name = tp ? tp.vaccine : t.replace(/^วัคซีน\s*/, "").trim() || "วัคซีน";
    const doses = list.map((r, i): SeriesDose => ({
      apptId: r.id, seq: r.series_seq ?? i + 1, label: r.series_label?.trim() || `เข็ม ${r.series_seq ?? i + 1}`, date: r.appoint_date,
      given: !!r.series_done || r.status === "attended", open: OPEN.has(r.status),
    })).sort((a, b) => a.seq - b.seq);
    const next = doses.find((d) => !d.given && d.open) ?? null;
    const hn = list[0].hn ?? "";
    const key = hn.replace(/^0+/, "");
    (out.get(key) ?? out.set(key, []).get(key)!).push({ seriesId: sid, name, total: doses.length, doses, next });
  }
  return out;
}

/** เข็มที่ฉีดแล้วจากนัดชุดวัคซีน ในรูปแบบแถววัคซีนของสมุด · nextDue อยู่ที่เข็มล่าสุดของชุด */
export function seriesRows(series: VaccineSeries[]): SeriesVaxRow[] {
  return series.flatMap((s) => {
    const given = s.doses.filter((d) => d.given);
    const last = given.at(-1);
    return given.map((d) => ({
      id: `appt:${d.apptId}`, name: s.name, doseNo: d.seq, doseTotal: s.total, givenOn: d.date,
      nextDue: d === last && s.next ? s.next.date : null, place: CLINIC_PLACE, source: "clinic" as const, fromAppt: true as const,
    }));
  });
}

/**
 * รวมวัคซีนที่บันทึกในสมุดกับเข็มจากนัด: วันเดียวกันชื่อเดียวกัน (หรือเป็นเข็มที่บันทึกจาก visit วันเดียวกัน) นับเป็นเข็มเดียว
 * แถวในสมุดที่ไม่มีวันนัดเข็มถัดไป เติมจากนัดให้
 */
export function mergeVaccines<T extends { name: string; givenOn: string; nextDue: string | null; source: string }>(book: T[], fromAppt: SeriesVaxRow[]): (T | SeriesVaxRow)[] {
  const out: (T | SeriesVaxRow)[] = [...book];
  for (const a of fromAppt) {
    const same = book.find((b) => b.givenOn === a.givenOn && b.source === "clinic");
    if (same) { if (!same.nextDue && a.nextDue) same.nextDue = a.nextDue; continue; }
    out.push(a);
  }
  return out;
}

/** วันที่ HN มีเข็มจากนัดชุดวัคซีนที่ฉีดแล้ว (ใช้ปิดงาน "รอบันทึกวัคซีน" อัตโนมัติ) */
export async function givenDoseDays(hns: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  for (const [hn, list] of await vaccineSeriesOf(hns)) {
    const s = new Set<string>();
    for (const x of list) for (const d of x.doses) if (d.given) s.add(d.date);
    out.set(hn, s);
  }
  return out;
}
