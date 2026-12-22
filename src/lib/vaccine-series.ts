// เชื่อมสมุดสุขภาพกับนัดชุดวัคซีน (ระบบนัด): เข็มที่ฉีดแล้ว + นัดเข็มถัดไป มาจากนัดชุดวัคซีนของ HN โดยตรง
// ไม่ต้องบันทึกซ้ำ · ระบบนัดเป็นตัวส่งเตือน LINE ตามเดิม
import { supabaseAdmin } from "./supabase/admin";
import { hnVariants } from "./patient-link-store";
import { contraceptiveLabel, isContraceptive, isVaccineLine, normalizeVaccineCodes, vaccineNameFor } from "./health-book-staff-rules";

export const CLINIC_PLACE = "แฮปปี้เวลล์ คลินิกเวชกรรม";
const OPEN = new Set(["scheduled", "confirmed", "reschedule_requested"]);
const VACCINE_WORD = /วัคซีน|vaccin/i;

export interface SeriesDose { apptId: string; seq: number; label: string; date: string; given: boolean; open: boolean }
/** name = ชื่อที่คนไข้เข้าใจ (ภาษาไทย เช่น พิษสุนัขบ้า) · fullName = ชื่อยาเต็มใน iService สำหรับเจ้าหน้าที่ */
export interface VaccineSeries { seriesId: string; name: string; fullName: string | null; total: number; doses: SeriesDose[]; next: SeriesDose | null }
/** แถวในรูปแบบวัคซีนของสมุด (เข็มที่ฉีดแล้ว) · id ขึ้นต้น appt: = มาจากนัด แก้ที่หน้านัดหมาย */
export interface SeriesVaxRow { id: string; name: string; doseNo: number; doseTotal: number | null; givenOn: string; nextDue: string | null; place: string | null; source: "clinic"; fromAppt: true; fromHis?: boolean; fullName: string | null }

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
  // ชนิดวัคซีนจริงของชุด: ยาวัคซีนที่จ่ายใน iService วันที่ฉีดเข็มในชุด (ชื่อชุดมักเป็นเหตุผลนัดกว้าง ๆ เช่น "ฉีดยา-วัคซีน")
  const drugOn = await vaccineDrugsOn(vars, [...new Set(rows.filter((r) => r.series_done || r.status === "attended").map((r) => r.appoint_date))]);
  const tplOf = new Map(((tpl ?? []) as { name: string; vaccine: string; code: string | null }[]).map((t) => [t.name.trim(), t]));
  const bySeries = new Map<string, ApptRow[]>();
  for (const r of rows) (bySeries.get(r.series_id) ?? bySeries.set(r.series_id, []).get(r.series_id)!).push(r);
  for (const [sid, list] of bySeries) {
    const t = title.get(sid) ?? "";
    const tp = tplOf.get(t);
    const purposes = list.map((r) => r.purpose_text ?? "").join(" ");
    const contra = isContraceptive(t) || isContraceptive(purposes);
    if (!tp && !contra && !VACCINE_WORD.test(t) && !VACCINE_WORD.test(purposes)) continue;
    const drug = list.map((r) => drugOn.get(`${(r.hn ?? "").replace(/^0+/, "")}:${r.appoint_date}`)).find(Boolean) ?? null;
    const plain = tp ? tp.vaccine : contra ? contraceptiveLabel(`${t} ${purposes}`) : GENERIC_TITLE.test(t) ? "" : t.replace(/^วัคซีน\s*/, "").trim();
    const name = drug ? vaccineGroupOf(drug, plain || drug) : plain || "วัคซีน";
    const doses = list.map((r, i): SeriesDose => ({
      apptId: r.id, seq: r.series_seq ?? i + 1, label: r.series_label?.trim() || `เข็ม ${r.series_seq ?? i + 1}`, date: r.appoint_date,
      given: !!r.series_done || r.status === "attended", open: OPEN.has(r.status),
    })).sort((a, b) => a.seq - b.seq);
    const next = doses.find((d) => !d.given && d.open) ?? null;
    const hn = list[0].hn ?? "";
    const key = hn.replace(/^0+/, "");
    (out.get(key) ?? out.set(key, []).get(key)!).push({ seriesId: sid, name, fullName: drug, total: doses.length, doses, next });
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
      nextDue: d === last && s.next ? s.next.date : null, place: CLINIC_PLACE, source: "clinic" as const, fromAppt: true as const, fullName: s.fullName,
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

// ---------------------------------------------------------------------------
// วัคซีนจากประวัติการจ่ายยาใน iService (ทุก visit ที่ DocDesk เก็บไว้) · ใช้ให้ประวัติวัคซีนครบแม้ไม่ได้ทำนัดชุด
// ---------------------------------------------------------------------------
const GENERIC_TITLE = /^(ฉีดยา|ฉีด|นัดฉีด)?\s*-?\s*วัคซีน\s*$|^ฉีดยา/;
/** ยาวัคซีนที่จ่ายใน iService ของ HN ในวันที่ระบุ: "HN:วันที่" → ชื่อยา */
async function vaccineDrugsOn(hnVars: string[], dates: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!hnVars.length || !dates.length) return out;
  const db = supabaseAdmin();
  const [{ data: vs }, { data: st }] = await Promise.all([
    db.from("his_visit_cache").select("vn, hn, visit_date").in("hn", hnVars).in("visit_date", dates.slice(0, 200)),
    db.from("settings").select("value").eq("key", "health_book_vaccine_codes").maybeSingle(),
  ]);
  const visits = (vs ?? []) as { vn: string; hn: string; visit_date: string }[];
  if (!visits.length) return out;
  const codes = normalizeVaccineCodes((st as { value?: unknown } | null)?.value);
  const { data: ls } = await db.from("his_visit_drug_cache").select("vn, icode, drug_name").in("vn", visits.map((v) => v.vn));
  const visit = new Map(visits.map((v) => [v.vn, v]));
  for (const l of (ls ?? []) as { vn: string; icode: string; drug_name: string }[]) {
    if (!isVaccineLine(l.icode, l.drug_name, codes)) continue;
    const v = visit.get(l.vn)!;
    const k = `${v.hn.replace(/^0+/, "")}:${v.visit_date}`;
    if (!out.has(k)) out.set(k, l.drug_name.trim());
  }
  return out;
}

const GROUPS: [RegExp, string][] = [
  [/hepatitis\s*b|\bhbv?\b|engerix|euvax|heberbiovac/i, "ตับอักเสบบี"], [/hepatitis\s*a|havrix|avaxim/i, "ตับอักเสบเอ"],
  [/rabies|verorab|speeda|rabipur|abhayrab/i, "พิษสุนัขบ้า"], [/hpv|gardasil|cervarix/i, "HPV"], [/influenza|\bflu\b|vaxigrip|fluarix|influvac/i, "ไข้หวัดใหญ่"],
  [/tetanus|\btdap?\b|\bdt\b|boostrix|adacel|\btt\b/i, "บาดทะยัก"], [/dengue|qdenga/i, "ไข้เลือดออก"], [/pneumo|prevnar|pneumovax|vaxneuvance/i, "ปอดอักเสบ"], [/zoster|shingrix/i, "งูสวัด"],
  [/varicella|varivax|varilrix/i, "อีสุกอีใส"], [/\bmmr\b|measles|priorix/i, "หัด คางทูม หัดเยอรมัน"], [/japanese|\bje\b|imojev/i, "ไข้สมองอักเสบ (JE)"],
  [/typhoid|typhim/i, "ไทฟอยด์"], [/mening|menactra|nimenrix/i, "ไข้กาฬหลังแอ่น"], [/\brsv\b|arexvy|abrysvo/i, "RSV"], [/covid|comirnaty|spikevax/i, "โควิด-19"], [/rota/i, "โรต้า"],
];
export const vaccineGroupOf = (drugName: string, fallback: string) => (isContraceptive(drugName) ? contraceptiveLabel(drugName) : GROUPS.find(([re]) => re.test(drugName))?.[1] ?? fallback);

export async function hisVaccineRows(hn: string): Promise<SeriesVaxRow[]> {
  const db = supabaseAdmin();
  const [{ data: vs }, { data: st }] = await Promise.all([
    db.from("his_visit_cache").select("vn, visit_date").in("hn", hnVariants(hn)).order("visit_date").limit(500),
    db.from("settings").select("value").eq("key", "health_book_vaccine_codes").maybeSingle(),
  ]);
  const visits = (vs ?? []) as { vn: string; visit_date: string }[];
  if (!visits.length) return [];
  const codes = normalizeVaccineCodes((st as { value?: unknown } | null)?.value);
  const dateOf = new Map(visits.map((v) => [v.vn, v.visit_date]));
  const { data: ls } = await db.from("his_visit_drug_cache").select("vn, icode, drug_name").in("vn", visits.map((v) => v.vn)).limit(2000);
  const lines = ((ls ?? []) as { vn: string; icode: string; drug_name: string }[]).filter((l) => isVaccineLine(l.icode, l.drug_name, codes));
  const rows = lines.map((l) => {
    const name = vaccineGroupOf(l.drug_name, vaccineNameFor(l.icode, l.drug_name.trim(), codes));
    return { id: `his:${l.vn}:${l.icode}`, name, fullName: l.drug_name.trim(), doseNo: 0, doseTotal: null, givenOn: dateOf.get(l.vn)!, nextDue: null, place: CLINIC_PLACE, source: "clinic" as const, fromAppt: true as const, fromHis: true };
  }).sort((a, b) => a.givenOn.localeCompare(b.givenOn));
  return rows;
}

/** วัคซีนจากคลินิกทั้งหมดของ HN: นัดชุดวัคซีน + ประวัติจ่ายยา (วันเดียวกันนับครั้งเดียว ใช้ข้อมูลนัดก่อน) */
export async function clinicVaccineRows(hn: string): Promise<SeriesVaxRow[]> {
  const [series, his] = await Promise.all([
    vaccineSeriesOf([hn]).then((m) => m.get(hn.replace(/^0+/, "")) ?? []).catch(() => [] as VaccineSeries[]),
    hisVaccineRows(hn).catch(() => [] as SeriesVaxRow[]),
  ]);
  const fromSeries = seriesRows(series);
  const out = [...fromSeries];
  for (const h of his) if (!out.some((x) => x.givenOn === h.givenOn)) out.push(h);
  return out;
}

/** เติมเลขเข็มให้แถวที่ไม่รู้เข็ม (จากประวัติจ่ายยา): ลำดับตามวันในวัคซีนชื่อเดียวกัน */
export function numberDoses<T extends { name: string; givenOn: string; doseNo: number }>(list: T[]): T[] {
  const byName = new Map<string, T[]>();
  for (const v of [...list].sort((a, b) => a.givenOn.localeCompare(b.givenOn))) (byName.get(v.name) ?? byName.set(v.name, []).get(v.name)!).push(v);
  for (const vs of byName.values()) vs.forEach((v, i) => { if (!v.doseNo) v.doseNo = Math.max(i + 1, (vs[i - 1]?.doseNo ?? 0) + 1); });
  return list;
}
