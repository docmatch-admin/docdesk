import { supabaseAdmin } from "./supabase/admin";
import { lookOn, type DrugLook } from "./drug-look-rules";
import { looksFor } from "./drug-looks";
import { masterOn } from "./drug-master";
import { callModel } from "./ai";
import { loadAppointmentSettings } from "./appointment-store";
import { drugExpiries, type DrugExpiry } from "./drug-expiry";
import { hnVariants, normalizeHn } from "./patient-link-store";
import { cleanHisText, normalizeDrugName, shortHn, subjectOfHn } from "./health-book-rules";
import {
  checkLabelInput, formFromUnit, LABEL_TEXT_FIELDS, LABEL_AI_SYSTEM, labelAiUser, normalizeExp, parseLabelDraft, validExp,
  type DrugLabelInfo, type LabelHeader, type LabelLang, type LabelMed,
} from "./drug-label-rules";

/**
 * ฉลากยาของยาในสมุด (ยาที่คลินิกสั่งและเจ้าหน้าที่ติ๊กว่าจ่ายจริงแล้วเท่านั้น)
 * ข้อมูลฉลากเก็บรายตัวยา (รหัสยา iService) · ยาที่ยังไม่มีข้อมูล AI ร่างให้ครั้งแรก แล้วรอเจ้าหน้าที่ยืนยัน
 * AI ได้แค่ชื่อยาและหน่วย ไม่มีข้อมูลคนไข้
 */
export class LabelError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

const db = () => supabaseAdmin();
const DEFAULT_CLINIC_TH = "แฮปปี้เวลล์ คลินิกเวชกรรม";
export const LABEL_CLINIC_KEY = "health_book_label_clinic";
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,64}$/.test(v);

function hnOrThrow(raw: unknown): string {
  const hn = typeof raw === "string" ? normalizeHn(raw) : null;
  if (!hn) throw new LabelError("HN ไม่ถูกต้อง", 404);
  return hn;
}

/** ชื่อและที่อยู่คลินิกบนฉลาก (ตั้งค่า > สมุดสุขภาพ) */
export interface LabelClinic { th: string; address: string; addressEn: string }
const DEFAULT_ADDRESS = "193,195 ชั้น 1 ถ.ประชาอุทิศ บางมด ทุ่งครุ กทม";
const DEFAULT_ADDRESS_EN = "193, 195 1st Floor, Pracha Uthit Rd, Bang Mot, Thung Khru, Bangkok";
export async function labelClinic(): Promise<LabelClinic> {
  const { data } = await db().from("settings").select("value").eq("key", LABEL_CLINIC_KEY).maybeSingle();
  const v = ((data as { value?: Record<string, unknown> } | null)?.value ?? {}) as Record<string, unknown>;
  const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  return { th: s(v.th) || DEFAULT_CLINIC_TH, address: s(v.address) || DEFAULT_ADDRESS, addressEn: s(v.addressEn) || DEFAULT_ADDRESS_EN };
}

interface LabelDb {
  icode: string; name: string; th_name: string; form_th: string; form_en: string; ind_th: string; ind_en: string;
  warn_th: string; warn_en: string; repack: boolean; last_exp: string | null; confirmed: boolean;
}
const LABEL_COLS = "icode, name, th_name, form_th, form_en, ind_th, ind_en, warn_th, warn_en, repack, last_exp, confirmed";
const viewInfo = (r: LabelDb): DrugLabelInfo => ({
  icode: r.icode, name: r.name, thName: r.th_name, formTh: r.form_th, formEn: r.form_en, indTh: r.ind_th, indEn: r.ind_en,
  warnTh: r.warn_th, warnEn: r.warn_en, repack: r.repack, lastExp: r.last_exp, confirmed: r.confirmed,
});

/** เวลาสูงสุดที่รอ AI ร่างฉลาก 1 ยา · เกินแล้วไม่บันทึกร่าง ให้เจ้าหน้าที่กรอกเอง (หน้าต่างฉลากรอ 10 วินาที) */
export const LABEL_DRAFT_TIMEOUT_MS = 9_000;
const blankInfo = (icode: string, name: string, unit: string | null): DrugLabelInfo => {
  const form = formFromUnit(unit);
  return { icode, name, thName: "", formTh: form.th, formEn: form.en, indTh: "", indEn: "", warnTh: "", warnEn: "", repack: false, lastExp: null, confirmed: false };
};

/** AI ร่างข้อมูลฉลากของยาที่ยังไม่มี แล้วบันทึกเป็นร่าง (confirmed = false) · AI ใช้ไม่ได้หรือเกินเวลา = null (ไม่บันทึก) */
async function draftLabel(icode: string, name: string, unit: string | null, timeoutMs: number): Promise<DrugLabelInfo | null> {
  const form = formFromUnit(unit);
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const reply = await Promise.race([
      callModel<unknown>({ task: "draft", system: LABEL_AI_SYSTEM, user: labelAiUser(name, unit), temperature: 0.1 }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { expired = true; reject(new Error("AI ร่างฉลากเกินเวลา")); }, timeoutMs); }),
    ]);
    if (expired) return null;
    const d = parseLabelDraft(reply);
    const row = {
      icode, name, th_name: d.thName, form_th: d.formTh || form.th, form_en: d.formEn || form.en, ind_th: d.indTh, ind_en: d.indEn,
      warn_th: d.warnTh, warn_en: d.warnEn, repack: false, confirmed: false, updated_at: new Date().toISOString(),
    };
    // ยาตัวเดียวกันอาจถูกร่างพร้อมกันจากสองหน้าจอ หรือเจ้าหน้าที่กรอกเองไปก่อน: ถ้ามีแล้วใช้ของที่มี ไม่ทับ
    const { data } = await db().from("hb_drug_labels").upsert(row, { onConflict: "icode", ignoreDuplicates: true }).select(LABEL_COLS).maybeSingle();
    if (data) return viewInfo(data as LabelDb);
    const { data: had } = await db().from("hb_drug_labels").select(LABEL_COLS).eq("icode", icode).maybeSingle();
    if (had) return viewInfo(had as LabelDb);
  } catch (e) {
    console.error("drug label AI draft failed", icode, e instanceof Error ? e.message : e);
  } finally {
    clearTimeout(timer);
  }
  return null;
}

/** ร่างที่กำลังทำอยู่ในเครื่องนี้ (กันเปิดหน้าต่างฉลากซ้ำแล้วเรียก AI ซ้ำ) */
const inflight = new Map<string, Promise<{ info: DrugLabelInfo; drafted: boolean }>>();

/**
 * ร่างฉลากยา 1 ตัว (หน้าต่างฉลากเรียกทีละยา · สคริปต์ร่างล่วงหน้าก็ใช้)
 * มีข้อมูลฉลากอยู่แล้ว (ร่างหรือยืนยันแล้ว) = คืนของเดิม ไม่เรียก AI · ร่างไม่ได้ = ช่องว่าง (รูปแบบยาจากหน่วย) drafted = false
 */
export async function draftDrugLabel(icode: unknown, timeoutMs = LABEL_DRAFT_TIMEOUT_MS): Promise<{ info: DrugLabelInfo; drafted: boolean }> {
  if (!isId(icode)) throw new LabelError("ไม่พบยานี้", 404);
  const running = inflight.get(icode);
  if (running) return running;
  const job = (async () => {
    const { data: had } = await db().from("hb_drug_labels").select(LABEL_COLS).eq("icode", icode).maybeSingle();
    if (had) return { info: viewInfo(had as LabelDb), drafted: false };
    const [{ data: meds }, { data: presets }, { data: lines }] = await Promise.all([
      db().from("hb_meds").select("name").eq("icode", icode).limit(1),
      db().from("hb_drug_presets").select("name").eq("icode", icode).limit(1),
      db().from("his_visit_drug_cache").select("unit").eq("icode", icode).limit(1),
    ]);
    const raw = ((meds ?? []) as { name: string }[])[0]?.name ?? ((presets ?? []) as { name: string }[])[0]?.name;
    if (!raw) throw new LabelError("ไม่พบยานี้", 404);
    const name = normalizeDrugName(raw);
    const unit = cleanHisText(((lines ?? []) as { unit: string | null }[])[0]?.unit ?? "") || null;
    const info = await draftLabel(icode, name, unit, timeoutMs);
    return info ? { info, drafted: true } : { info: blankInfo(icode, name, unit), drafted: false };
  })();
  inflight.set(icode, job);
  try { return await job; } finally { inflight.delete(icode); }
}

/**
 * stock = วันหมดอายุของล็อตที่จ่ายตาม FEFO จากระบบจัดซื้อยา (ไม่มี = null)
 * status "drafting" = ยาที่ยังไม่มีข้อมูลฉลาก (info = null): หน้าต่างฉลากเรียก POST action "draft" ทีละยาเอง ไม่รอ AI ในนี้
 */
export interface LabelItem { med: LabelMed; info: DrugLabelInfo | null; status: "ready" | "drafting"; date: string; stock: DrugExpiry | null; relabel?: boolean; /** รูปยาที่ตั้งไว้ ณ วันที่จ่าย */ look?: DrugLook | null }
export interface LabelSheet { header: Omit<LabelHeader, "date">; lang: LabelLang; items: LabelItem[]; /** ข้อความฉลากที่ตรวจแล้วแก้ได้ที่ระบบยาที่เดียว */ master: boolean }

/**
 * ยาที่จะพิมพ์ฉลาก: ทั้ง visit (vn) หรือยาที่เลือก (ids) · เฉพาะยาที่คลินิกสั่งและมีรหัสยา
 * ภาษาเริ่มต้น: อังกฤษ เมื่อแชทของคนไข้ (ผูก HN นี้) เป็นภาษาอื่นที่ไม่ใช่ไทย
 */
export async function labelSheet(rawHn: unknown, opts: { vn?: unknown; ids?: unknown }): Promise<LabelSheet> {
  const hn = hnOrThrow(rawHn);
  const vars = hnVariants(hn);
  let q = db().from("hb_meds").select("id, name, icode, vn, dose, method, meal, times, prn, alt_day, note, start_date")
    .eq("subject", subjectOfHn(hn)).eq("active", true).eq("source", "clinic").not("icode", "is", null);
  if (opts.vn !== undefined) {
    if (!isId(opts.vn)) throw new LabelError("ไม่พบ visit นี้", 404);
    q = q.eq("vn", opts.vn);
  } else {
    const ids = Array.isArray(opts.ids) ? opts.ids.filter(isId).slice(0, 30) : [];
    if (!ids.length) throw new LabelError("ไม่ได้เลือกยา");
    q = q.in("id", ids);
  }
  const { data: meds } = await q.order("created_at");
  const rows = (meds ?? []) as { id: string; name: string; icode: string; vn: string | null; dose: string | null; method: string | null; meal: "before" | "after" | null; times: string[] | null; prn: boolean; alt_day: boolean; note: string | null; start_date: string }[];
  if (!rows.length) throw new LabelError("ยังไม่มียาที่บันทึกว่าจ่ายจริง จึงพิมพ์ฉลากไม่ได้", 404);
  const vns = [...new Set(rows.map((r) => r.vn).filter(isId))];
  const icodes = [...new Set(rows.map((r) => r.icode))];
  const [{ data: lines }, { data: visits }, { data: labels }, settings, clinic, lang, stock, { data: edits }, looks, master] = await Promise.all([
    vns.length ? db().from("his_visit_drug_cache").select("vn, icode, qty, unit").in("vn", vns).in("icode", icodes) : Promise.resolve({ data: [] }),
    db().from("his_visit_cache").select("vn, patient_name, visit_date").in("hn", vars).order("visit_date", { ascending: false }).limit(20),
    db().from("hb_drug_labels").select(LABEL_COLS).in("icode", icodes),
    loadAppointmentSettings(),
    labelClinic(),
    defaultLang(vars),
    drugExpiries(icodes),
    // จำนวนที่เจ้าหน้าที่แก้ + ฉลากที่ต้องพิมพ์ใหม่ (ยังไม่ได้รัน migration 101 = error → ใช้จำนวนจาก iService)
    db().from("hb_meds").select("id, qty, unit, relabel").in("id", rows.map((r) => r.id)),
    looksFor(icodes).catch(() => []),
    masterOn(),
  ]);
  const editOf = new Map(((edits ?? []) as { id: string; qty: number | string | null; unit: string | null; relabel: boolean | null }[]).map((e) => [e.id, e]));
  const lineOf = new Map(((lines ?? []) as { vn: string; icode: string; qty: number | string | null; unit: string | null }[]).map((l) => [`${l.vn}:${l.icode}`, l]));
  const vRows = (visits ?? []) as { vn: string; patient_name: string | null; visit_date: string }[];
  const dateOf = new Map(vRows.map((v) => [v.vn, v.visit_date]));
  const have = new Map(((labels ?? []) as LabelDb[]).map((r) => [r.icode, viewInfo(r)]));
  const patient = cleanHisText(vRows.find((v) => v.patient_name)?.patient_name ?? "") || (await linkedName(vars)) || `HN ${shortHn(hn)}`;
  return {
    header: { clinicTh: clinic.th, clinicEn: settings.clinic_name_en?.trim() || clinic.th, address: clinic.address, addressEn: clinic.addressEn, phone: settings.clinic_phone?.trim() ?? "", patient, hn: shortHn(hn) },
    lang, master,
    items: rows.map((r) => {
      const l = r.vn ? lineOf.get(`${r.vn}:${r.icode}`) : undefined;
      const e = editOf.get(r.id);
      const qty = e?.qty ?? l?.qty;
      return {
        med: {
          id: r.id, name: normalizeDrugName(r.name), icode: r.icode, vn: r.vn, dose: r.dose, method: r.method, meal: r.meal, times: r.times ?? [],
          prn: r.prn, altDay: r.alt_day, note: r.note, qty: qty == null ? null : Number(qty), unit: cleanHisText(l?.unit ?? e?.unit ?? "") || null,
        },
        info: have.get(r.icode) ?? null,
        status: have.has(r.icode) ? "ready" : "drafting",
        date: (r.vn && dateOf.get(r.vn)) || r.start_date,
        stock: stock.get(r.icode) ?? null,
        look: lookOn(looks, r.icode, (r.vn && dateOf.get(r.vn)) || r.start_date),
        ...(e?.relabel ? { relabel: true } : {}),
      };
    }),
  };
}

async function linkedName(vars: string[]): Promise<string | null> {
  const { data } = await db().from("patient_links").select("patient_name").in("hn", vars).not("patient_name", "is", null).limit(1);
  return ((data ?? []) as { patient_name: string | null }[])[0]?.patient_name?.trim() || null;
}
/** ภาษาเริ่มต้นของฉลาก: แชทของคนไข้เอง (ไม่นับญาติ) ที่ผูก HN นี้ เป็นภาษาอื่นที่ไม่ใช่ไทย = อังกฤษ · query เดียว */
async function defaultLang(vars: string[]): Promise<LabelLang> {
  const { data } = await db().from("patient_links").select("role, conversations(contacts(language))").in("hn", vars);
  type Row = { role: string | null; conversations: { contacts: { language: string | null } | null } | null };
  return ((data ?? []) as unknown as Row[]).some((l) => {
    const lang = l.role !== "relative" ? l.conversations?.contacts?.language : null;
    return !!lang && lang !== "th";
  }) ? "en" : "th";
}

/** แก้ข้อมูลฉลากของยา · confirm = เจ้าหน้าที่ตรวจข้อมูลที่ AI ร่างแล้ว */
export async function saveDrugLabel(staffId: string, icode: unknown, b: Record<string, unknown>, confirm: boolean): Promise<DrugLabelInfo> {
  if (!isId(icode)) throw new LabelError("ไม่พบยานี้", 404);
  const checked = checkLabelInput(b);
  if ("error" in checked) throw new LabelError(checked.error);
  const { data: cur } = await db().from("hb_drug_labels").select(LABEL_COLS).eq("icode", icode).maybeSingle();
  let name = (cur as LabelDb | null)?.name;
  if (!name) {
    const { data: m } = await db().from("hb_meds").select("name").eq("icode", icode).limit(1);
    name = ((m ?? []) as { name: string }[])[0]?.name;
  }
  if (!name) throw new LabelError("ไม่พบยานี้", 404);
  const v = checked.value;
  if (cur && (cur as LabelDb).confirmed && (await masterOn())) {
    const was = viewInfo(cur as LabelDb);
    if (LABEL_TEXT_FIELDS.some((k) => v[k] !== undefined && was[k].trim() && v[k] !== was[k])) throw new LabelError("ฉลากที่ตรวจแล้วแก้ที่ระบบยา หน้าข้อมูลยา");
  }
  const row: Record<string, unknown> = {
    icode, name: normalizeDrugName(name), updated_by: staffId, updated_at: new Date().toISOString(),
    ...(v.thName !== undefined ? { th_name: v.thName } : {}), ...(v.formTh !== undefined ? { form_th: v.formTh } : {}), ...(v.formEn !== undefined ? { form_en: v.formEn } : {}),
    ...(v.indTh !== undefined ? { ind_th: v.indTh } : {}), ...(v.indEn !== undefined ? { ind_en: v.indEn } : {}),
    ...(v.warnTh !== undefined ? { warn_th: v.warnTh } : {}), ...(v.warnEn !== undefined ? { warn_en: v.warnEn } : {}),
    ...(v.repack !== undefined ? { repack: v.repack } : {}), ...(v.lastExp !== undefined ? { last_exp: v.lastExp } : {}),
  };
  if (confirm) {
    const next = { ...(cur ? viewInfo(cur as LabelDb) : {}), ...v } as Partial<DrugLabelInfo>;
    if (!next.thName?.trim()) throw new LabelError("ใส่ชื่อสามัญภาษาไทยก่อนยืนยัน");
    if (!next.formTh?.trim()) throw new LabelError("ใส่รูปแบบยาก่อนยืนยัน");
    if (!next.indTh?.trim()) throw new LabelError("ใส่ข้อบ่งใช้ก่อนยืนยัน");
    if (!next.warnTh?.trim()) throw new LabelError("ใส่คำเตือนอย่างน้อย 1 ข้อก่อนยืนยัน");
    row.confirmed = true;
  }
  const { data, error } = await db().from("hb_drug_labels").upsert(row, { onConflict: "icode" }).select(LABEL_COLS).maybeSingle();
  if (error || !data) throw new LabelError("บันทึกไม่สำเร็จ", 500);
  return viewInfo(data as LabelDb);
}

/** บันทึกว่าพิมพ์แล้ว · จำวันหมดอายุล่าสุดของยาแบ่งบรรจุ */
export async function logLabelPrint(staffId: string, rawHn: unknown, b: Record<string, unknown>) {
  const hn = hnOrThrow(rawHn);
  const ids = Array.isArray(b.ids) ? b.ids.filter(isId).slice(0, 30) : [];
  if (!ids.length) throw new LabelError("ไม่ได้เลือกยา");
  const lang: LabelLang = b.lang === "en" ? "en" : "th";
  const exps = (b.exps && typeof b.exps === "object" ? b.exps : {}) as Record<string, unknown>;
  const now = new Date().toISOString();
  await Promise.all(Object.entries(exps).flatMap(([icode, exp]) => {
    const e = typeof exp === "string" ? normalizeExp(exp) : "";
    return isId(icode) && validExp(e) ? [db().from("hb_drug_labels").update({ last_exp: e, updated_by: staffId, updated_at: now }).eq("icode", icode)] : [];
  }));
  // พิมพ์ทีละตัวจากรายการยา: ยาทั้งหมดมาจาก visit เดียวกัน = นับเป็นการพิมพ์ของ visit นั้น
  let vn = isId(b.vn) ? b.vn : null;
  if (!vn) {
    const { data } = await db().from("hb_meds").select("vn").in("id", ids);
    const vns = [...new Set(((data ?? []) as { vn: string | null }[]).map((m) => m.vn))];
    if (vns.length === 1 && vns[0]) vn = vns[0];
  }
  const qtys = (b.qtys && typeof b.qtys === "object" ? b.qtys : {}) as Record<string, unknown>;
  await Promise.all(ids.map((id) => db().from("hb_meds").update({ relabel: false, label_qty: typeof qtys[id] === "number" ? qtys[id] : null }).eq("id", id).eq("subject", subjectOfHn(hn))));
  await db().from("hb_label_prints").insert({ hn, vn, med_ids: ids, lang, printed_by: staffId, printed_at: now });
}
