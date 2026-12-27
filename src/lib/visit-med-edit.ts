import { supabaseAdmin } from "./supabase/admin";
import { cleanHisText, normalizeDrugName, subjectOfHn } from "./health-book-rules";
import { autoDays, isVaccineLine, rxPlan, usageText, type Meal, type Plan } from "./health-book-staff-rules";
import { AUTO_RX, drugLines, ehpDiffsOf, HbStaffError, hisLineOf, hnOrThrow, planRow, presetsOf, setReview, vaccineCodes, visitOf } from "./health-book-staff";
import { changeText, validQty, type EhpDiff, type HisBase, type MedChange } from "./visit-med-edit-rules";

/**
 * แก้ยาที่จ่ายของ visit (หลังบันทึก/พิมพ์ฉลากแล้ว): จำนวน · วิธีใช้ · เปลี่ยนยา · เพิ่ม · เอาออก
 * มีผลใน DocDesk (สมุดคนไข้ + ฉลาก) เท่านั้น ไม่แก้ EHP/iService · เปลี่ยน/เพิ่มยาต้องยืนยันกับแพทย์แล้ว
 */
const db = () => supabaseAdmin();
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,64}$/.test(v);
const COLS = "id, name, icode, active, dose, method, meal, times, prn, alt_day, note, start_date, end_date, qty, unit, relabel, his_base, staff_id";
interface Row { id: string; name: string; icode: string | null; active: boolean; dose: string | null; method: string | null; meal: Meal; times: string[] | null; prn: boolean | null; alt_day: boolean | null; note: string | null; start_date: string; end_date: string | null; qty: number | string | null; unit: string | null; relabel: boolean | null; his_base: HisBase | null; staff_id: string | null }

const daysOf = (start: string, end: string | null) => (end ? Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400_000) + 1 : null);

export interface EditMed { id: string; icode: string; name: string; active: boolean; qty: number | null; unit: string | null; plan: Plan; days: number | null; start: string; diff: EhpDiff | null; ehpUse: string | null }
export interface VisitMeds { vn: string; date: string; printed: number; meds: EditMed[]; history: { at: string; text: string }[] }

async function rowsOf(subject: string, vn: string): Promise<Row[]> {
  const { data, error } = await db().from("hb_meds").select(COLS).eq("subject", subject).eq("vn", vn).eq("source", "clinic").order("created_at");
  if (error) throw new HbStaffError("ยังแก้ยาไม่ได้ ต้องรันไฟล์ SQL 101 ใน Supabase ก่อน", 503);
  return ((data ?? []) as unknown as Row[]).filter((r) => r.icode);
}

export async function visitMeds(rawHn: unknown, vn: unknown): Promise<VisitMeds> {
  const hn = hnOrThrow(rawHn);
  const v = await visitOf(hn, vn);
  const [rows, lines, { data: prints }, { data: edits }] = await Promise.all([
    rowsOf(subjectOfHn(hn), v.vn),
    drugLines([v.vn], await vaccineCodes()),
    db().from("hb_label_prints").select("med_ids, printed_by, printed_at").eq("vn", v.vn).order("printed_at", { ascending: false }).limit(20),
    db().from("hb_visit_med_edits").select("changes, staff_id, created_at").eq("vn", v.vn).order("created_at", { ascending: false }).limit(20),
  ]);
  const diffs = (await ehpDiffsOf([v.vn], lines)).get(v.vn);
  const pr = (prints ?? []) as { med_ids: string[] | null; printed_by: string | null; printed_at: string }[];
  const ed = (edits ?? []) as { changes: MedChange[]; staff_id: string | null; created_at: string }[];
  const who = [...new Set([...pr.map((p) => p.printed_by), ...ed.map((e) => e.staff_id)].filter(isId))];
  const { data: staff } = who.length ? await db().from("staff").select("id, display_name").in("id", who) : { data: [] };
  const nameOf = new Map(((staff ?? []) as { id: string; display_name: string }[]).map((s) => [s.id, s.display_name]));
  const by = (id: string | null) => (id && nameOf.get(id) ? ` · ${nameOf.get(id)}` : "");
  const ls = lines.get(v.vn) ?? [];
  return {
    vn: v.vn, date: v.visit_date, printed: pr.length,
    // ยาที่เอาออกแล้วแสดงเฉพาะเมื่อ EHP เพิ่งเปลี่ยนยานั้น
    meds: rows.filter((r) => r.active || diffs?.has(r.id)).map((r) => {
      const l = ls.find((x) => x.icode === r.icode);
      const diff = diffs?.get(r.id) ?? null;
      const qty = r.qty ?? l?.qty ?? null;
      return {
        id: r.id, icode: r.icode!, name: normalizeDrugName(r.name), active: r.active, qty: qty == null ? null : Number(qty), unit: l?.unit ?? r.unit,
        plan: { dose: r.dose ?? "", method: r.method ?? "รับประทาน", meal: r.meal, times: [...(r.times ?? [])].sort(), prn: !!r.prn, altDay: !!r.alt_day, note: r.note ?? "" },
        days: daysOf(r.start_date, r.end_date), start: r.start_date, diff,
        ehpUse: diff?.now?.usage ? usageText(rxPlan(diff.now.usage, diff.now.unit)) : null,
      };
    }),
    history: [
      ...pr.map((p) => ({ at: p.printed_at, text: `พิมพ์ฉลาก ${p.med_ids?.length ?? 0} ดวง${by(p.printed_by)}` })),
      ...ed.map((e) => ({ at: e.created_at, text: `แก้ยา: ${e.changes.map(changeText).join(" · ")}${by(e.staff_id)}` })),
    ].sort((a, b) => b.at.localeCompare(a.at)),
  };
}

export interface DrugHit { icode: string; name: string; unit: string | null; plan: Plan | null }
/** ยาที่คลินิกเคยจ่าย (รหัสยา iService) ค้นด้วยชื่อ · ไม่รวมวัคซีน */
export async function searchDrugs(q: unknown): Promise<DrugHit[]> {
  const t = typeof q === "string" ? q.replace(/[%_,()\\*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) : "";
  if (t.length < 2) return [];
  const since = new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10);
  const [{ data }, codes] = await Promise.all([
    db().from("his_visit_drug_cache").select("icode, drug_name, unit").ilike("drug_name", `%${t}%`).gte("visit_date", since).order("visit_date", { ascending: false }).limit(300),
    vaccineCodes(),
  ]);
  const seen = new Map<string, DrugHit & { n: number }>();
  for (const r of (data ?? []) as { icode: string; drug_name: string; unit: string | null }[]) {
    const had = seen.get(r.icode);
    if (had) { had.n++; continue; }
    if (isVaccineLine(r.icode, r.drug_name, codes)) continue;
    seen.set(r.icode, { icode: r.icode, name: normalizeDrugName(r.drug_name), unit: cleanHisText(r.unit) || null, plan: null, n: 1 });
  }
  const top = [...seen.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 8);
  const presets = await presetsOf(top.map((d) => d.icode));
  return top.map(({ n: _n, ...d }) => ({ ...d, plan: presets[d.icode] ?? null }));
}

async function drugOf(icode: string): Promise<{ name: string; unit: string | null }> {
  const { data } = await db().from("his_visit_drug_cache").select("icode, drug_name, unit").eq("icode", icode).limit(1);
  const d = ((data ?? []) as { icode: string; drug_name: string; unit: string | null }[])[0];
  if (!d) throw new HbStaffError("ไม่พบยานี้ในรายการยาของคลินิก", 404);
  if (isVaccineLine(d.icode, d.drug_name, await vaccineCodes())) throw new HbStaffError("รายการนี้เป็นวัคซีน บันทึกที่ส่วนวัคซีน");
  return { name: normalizeDrugName(d.drug_name), unit: cleanHisText(d.unit) || null };
}

/**
 * items: { op: "set", id, icode, qty, ...วิธีใช้ } แก้ (icode ต่างจากเดิม = เปลี่ยนยา) · { op: "add", icode, qty, ...วิธีใช้ } · { op: "remove", id }
 *        { op: "ehp", id } ใช้ตาม EHP · { op: "keep", id } คงที่แก้ไว้ (ไม่เตือนจนกว่า EHP จะเปลี่ยนอีก)
 * ตรวจครบทุกข้อก่อนค่อยบันทึก
 */
export async function saveVisitMeds(staffId: string, rawHn: unknown, b: Record<string, unknown>): Promise<{ relabel: number }> {
  const hn = hnOrThrow(rawHn);
  const v = await visitOf(hn, b.vn);
  const subject = subjectOfHn(hn);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
  if (!items.length) throw new HbStaffError("ยังไม่ได้แก้อะไร");
  const [rows, lines, { data: prints }] = await Promise.all([
    rowsOf(subject, v.vn), drugLines([v.vn], await vaccineCodes()),
    db().from("hb_label_prints").select("id").eq("vn", v.vn).limit(1),
  ]);
  const ls = lines.get(v.vn) ?? [];
  const lineOf = (icode: string) => ls.find((l) => l.icode === icode);
  const baseOf = (icode: string): HisBase => { const l = lineOf(icode); return { line: l ? hisLineOf(l) : null }; };
  const printed = !!((prints ?? []) as unknown[]).length;
  const now = new Date().toISOString();
  const touched = new Set<string>();
  const after = new Set(rows.filter((r) => r.active).map((r) => r.icode!));
  const updates: { id: string; patch: Record<string, unknown> }[] = [], inserts: Record<string, unknown>[] = [], changes: MedChange[] = [];
  let needDoctor = false;

  const rowFor = (id: unknown) => {
    const r = rows.find((x) => x.id === id);
    if (!r) throw new HbStaffError("รายการยาเปลี่ยนไปแล้ว ปิดแล้วเปิดใหม่อีกครั้ง", 409);
    if (touched.has(r.id)) throw new HbStaffError("ข้อมูลไม่ถูกต้อง");
    touched.add(r.id);
    return r;
  };
  const qtyOf = (x: Record<string, unknown>, name: string) => { if (!validQty(x.qty)) throw new HbStaffError(`ใส่จำนวน ${name}`); return x.qty; };
  const place = async (icode: string, qty: number, plan: ReturnType<typeof planRow>, base: HisBase) => {
    if (after.has(icode)) throw new HbStaffError("ยานี้มีใน visit นี้แล้ว แก้จำนวนที่ตัวเดิมได้เลย", 409);
    after.add(icode);
    const d = await drugOf(icode);
    const body = { ...plan, name: d.name, qty, unit: d.unit, relabel: printed, his_base: base, active: true, staff_id: staffId, updated_at: now };
    // ยาตัวนี้เคยอยู่ใน visit แล้วเอาออก: ใช้แถวเดิม
    const old = rows.find((r) => r.icode === icode && !r.active && !touched.has(r.id));
    if (old) { touched.add(old.id); updates.push({ id: old.id, patch: body }); }
    else inserts.push({ subject, source: "clinic", vn: v.vn, icode, remind: false, created_by: `staff:${staffId}`, ...body });
    return d;
  };

  // เอาออก/เปลี่ยนก่อน แล้วค่อยเพิ่ม (สลับยากันได้ในครั้งเดียว)
  const order = { remove: 0, ehp: 1, keep: 1, set: 2, add: 3 } as Record<string, number>;
  for (const x of [...items].sort((a, c) => (order[String(a.op)] ?? 9) - (order[String(c.op)] ?? 9))) {
    if (x.op === "remove") {
      const r = rowFor(x.id);
      if (!r.active) continue;
      after.delete(r.icode!);
      updates.push({ id: r.id, patch: { active: false, relabel: false, his_base: baseOf(r.icode!), staff_id: staffId, updated_at: now } });
      changes.push({ kind: "remove", name: normalizeDrugName(r.name) });
    } else if (x.op === "keep") {
      const r = rowFor(x.id);
      updates.push({ id: r.id, patch: { his_base: baseOf(r.icode!), updated_at: now } });
    } else if (x.op === "ehp") {
      const r = rowFor(x.id);
      const l = lineOf(r.icode!);
      if (!l) {
        after.delete(r.icode!);
        updates.push({ id: r.id, patch: { active: false, relabel: false, his_base: null, staff_id: null, created_by: AUTO_RX, updated_at: now } });
        changes.push({ kind: "remove", name: normalizeDrugName(r.name) });
        continue;
      }
      const src: Plan = l.usage ? rxPlan(l.usage, l.unit) : { dose: r.dose ?? "", method: r.method ?? "รับประทาน", meal: r.meal, times: r.times ?? [], prn: !!r.prn, altDay: !!r.alt_day, note: r.note ?? "" };
      const days = autoDays(l.qty, l.unit, src.dose, src.times.length, src) ?? daysOf(r.start_date, r.end_date);
      const plan = planRow({ ...src, note: src.note || r.note || "", days }, v.visit_date);
      if (!r.active && after.has(r.icode!)) throw new HbStaffError("ยานี้มีใน visit นี้แล้ว", 409);
      after.add(r.icode!);
      updates.push({ id: r.id, patch: { ...plan, qty: null, unit: l.unit, active: true, relabel: printed, his_base: null, staff_id: null, created_by: AUTO_RX, updated_at: now } });
      changes.push({ kind: "ehp", name: normalizeDrugName(r.name) });
    } else if (x.op === "set") {
      const r = rowFor(x.id);
      if (!r.active) throw new HbStaffError("รายการยาเปลี่ยนไปแล้ว ปิดแล้วเปิดใหม่อีกครั้ง", 409);
      const name = normalizeDrugName(r.name), plan = planRow(x, v.visit_date);
      if (isId(x.icode) && x.icode !== r.icode) {
        needDoctor = true;
        after.delete(r.icode!);
        updates.push({ id: r.id, patch: { active: false, relabel: false, his_base: baseOf(r.icode!), staff_id: staffId, updated_at: now } });
        const d = await place(x.icode, qtyOf(x, "ยาที่เปลี่ยน"), plan, { ...baseOf(x.icode), swapOf: r.his_base?.swapOf ?? r.icode });
        changes.push({ kind: "swap", name: d.name, from: name });
        continue;
      }
      const l = lineOf(r.icode!);
      const oldQty = r.qty ?? l?.qty ?? null;
      // ยาที่ iService ไม่ส่งจำนวนมา: แก้แค่วิธีใช้ได้
      const qty = x.qty == null && oldQty == null ? null : qtyOf(x, name);
      const oldUse = usageText({ dose: r.dose, meal: r.meal, times: r.times ?? [], method: r.method, prn: r.prn, alt_day: r.alt_day }), use = usageText({ ...plan, meal: plan.meal as Meal });
      const qtyDiff = (oldQty == null ? null : Number(oldQty)) !== qty;
      const useDiff = oldUse !== use || (r.note ?? null) !== plan.note;
      if (!qtyDiff && !useDiff && (r.end_date ?? null) === plan.end_date) continue;
      updates.push({ id: r.id, patch: { ...plan, start_date: r.start_date, qty, unit: l?.unit ?? r.unit, his_base: { ...baseOf(r.icode!), swapOf: r.his_base?.swapOf ?? null }, staff_id: staffId, updated_at: now, ...(printed && (qtyDiff || useDiff) ? { relabel: true } : {}) } });
      if (qtyDiff) changes.push({ kind: "qty", name, qtyFrom: oldQty == null ? null : Number(oldQty), qtyTo: qty, unit: l?.unit ?? r.unit });
      if (useDiff) changes.push({ kind: "use", name, useTo: use });
    } else if (x.op === "add") {
      if (!isId(x.icode)) throw new HbStaffError("เลือกยาก่อน");
      needDoctor = true;
      const d = await place(x.icode, qtyOf(x, "ยาที่เพิ่ม"), planRow(x, v.visit_date), baseOf(x.icode));
      changes.push({ kind: "add", name: d.name });
    } else throw new HbStaffError("ข้อมูลไม่ถูกต้อง");
  }
  if (needDoctor && b.doctorOk !== true) throw new HbStaffError("ติ๊กยืนยันกับแพทย์แล้วก่อนเปลี่ยนหรือเพิ่มยา");

  // ใส่ยาใหม่ก่อนเอายาเดิมออก: ถ้าสะดุดกลางทาง ยาไม่หายจากสมุด
  if (inserts.length) { const { error } = await db().from("hb_meds").insert(inserts); if (error) throw new HbStaffError("บันทึกยาไม่สำเร็จ", 500); }
  for (const u of updates) { const { error } = await db().from("hb_meds").update(u.patch).eq("id", u.id); if (error) throw new HbStaffError("บันทึกได้ไม่ครบ เปิดตรวจรายการยาอีกครั้ง", 500); }
  if (changes.length) {
    const { error } = await db().from("hb_visit_med_edits").insert({ vn: v.vn, hn, changes, doctor_ok: needDoctor, staff_id: staffId, created_at: now });
    if (error) console.error("visit med edit log failed", v.vn);
    await setReview(v.vn, hn, v.visit_date, staffId, "recorded");
  }
  const fresh = await rowsOf(subject, v.vn);
  return { relabel: fresh.filter((r) => r.active && r.relabel).length };
}
