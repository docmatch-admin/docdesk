// ฉลากยา 80 × 50 มม. (ประกาศ สธ. 2565): ข้อความบนฉลาก ไทย/อังกฤษ · สิ่งที่ขาดก่อนพิมพ์ · AI ร่าง → ยืนยัน · บันทึกการพิมพ์ · npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const ai = await import(fake("ai"));
const R = await import("../src/lib/drug-label-rules.ts");
const S = await import("../src/lib/drug-label-store.ts");

const HEADER = { clinicTh: "แฮปปี้เวลล์ คลินิกเวชกรรม", clinicEn: "HappiWell Medical Clinic", address: "193,195 ชั้น 1 ถ.ประชาอุทิศ บางมด ทุ่งครุ กทม", addressEn: "193, 195 1st Floor, Pracha Uthit Rd, Bang Mot, Thung Khru, Bangkok", phone: "02-000-4586", patient: "นายสมชาย ใจดี", hn: "4821", date: "2026-12-21" };
const INFO = { icode: "M1", name: "METFORMIN 500 MG", thName: "เมทฟอร์มิน", formTh: "ยาเม็ด", formEn: "tablet", indTh: "ลดระดับน้ำตาลในเลือด", indEn: "Lowers blood sugar", warnTh: "รับประทานพร้อมหรือหลังอาหารทันที", warnEn: "Take with food", repack: false, lastExp: null, confirmed: true };
const MED = { id: "m1", name: "METFORMIN 500 MG", icode: "M1", vn: "V1", dose: "1 เม็ด", method: "รับประทาน", meal: "after", times: ["18:00", "08:00"], prn: false, altDay: false, note: null, qty: 60, unit: "TAB" };

test("ฉลากไทย: ทั้ง 8 ข้อตามประกาศ และวิธีกินเป็นข้อความล้วน", () => {
  const v = R.labelView(MED, INFO, HEADER, "th");
  assert.equal(v.clinic, "แฮปปี้เวลล์ คลินิกเวชกรรม");
  assert.equal(v.phone, "โทร 02-000-4586");
  assert.equal(v.address, "193,195 ชั้น 1 ถ.ประชาอุทิศ บางมด ทุ่งครุ กทม");
  assert.equal(v.hnDate, "HN 4821 · 21/12/69");
  assert.equal(v.drug, "METFORMIN 500 MG");
  assert.equal(v.qty, "60 เม็ด");
  assert.equal(v.formLine, "เมทฟอร์มิน · ยาเม็ด");
  assert.equal(v.how, "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง");
  assert.equal(v.when, "หลังอาหาร เช้า · เย็น");
  assert.equal(v.ind, "ลดระดับน้ำตาลในเลือด");
  assert.equal(v.warn, "รับประทานพร้อมหรือหลังอาหารทันที");
  assert.equal(v.expText, "EXP ดูที่แผงยา");
});

test("ฉลากอังกฤษ: วิธีใช้ภาษาอังกฤษ วันที่ ค.ศ. ชื่อสามัญไทยยังอยู่", () => {
  const v = R.labelView({ ...MED, qty: 21, unit: "CAP", note: "รับประทานจนหมด", times: ["08:00", "12:00", "18:00"] }, { ...INFO, formEn: "capsule", repack: true }, HEADER, "en", "30/06/71");
  assert.equal(v.hnDate, "HN 4821 · 21/12/2026");
  assert.equal(v.qty, "21 capsules");
  assert.equal(v.formLine, "เมทฟอร์มิน · capsule");
  assert.equal(v.how, "Take 1 capsule, 3 times a day");
  assert.equal(v.when, "After meals: morning, noon, evening");
  assert.equal(v.note, "Finish the whole course");
  assert.equal(v.expText, "EXP 30/06/2028");
  assert.equal(v.clinic, "HappiWell Medical Clinic");
  assert.equal(v.address, "193, 195 1st Floor, Pracha Uthit Rd, Bang Mot, Thung Khru, Bangkok");
});

test("ยาเมื่อมีอาการ · ยาหยอดตา · วันเว้นวัน", () => {
  const prn = R.labelView({ ...MED, prn: true, times: [], meal: null, dose: "1-2 เม็ด" }, INFO, HEADER, "th");
  assert.equal(prn.how, "รับประทานครั้งละ 1-2 เม็ด");
  assert.equal(prn.when, "เมื่อมีอาการ");
  const eye = R.labelView({ ...MED, method: "หยอดตาขวา", dose: "1 หยด", meal: null, times: ["08:00", "12:00", "18:00", "21:00"] }, INFO, HEADER, "en");
  assert.equal(eye.how, "Put 1 drop in the right eye, 4 times a day");
  assert.equal(eye.when, "morning, noon, evening, bedtime");
  const alt = R.labelView({ ...MED, altDay: true, times: ["08:00"] }, INFO, HEADER, "th");
  assert.equal(alt.when, "หลังอาหาร เช้า · วันเว้นวัน");
});

test("ก่อนพิมพ์: ต้องยืนยันข้อมูล AI และยาแบ่งบรรจุต้องมี EXP ที่ถูกต้อง", () => {
  assert.deepEqual(R.labelMissing(INFO, "th", ""), []);
  assert.deepEqual(R.labelMissing({ ...INFO, confirmed: false }, "th", ""), ["ยืนยันข้อมูล"]);
  assert.deepEqual(R.labelMissing({ ...INFO, repack: true }, "th", "31/13/71"), ["วันหมดอายุ"]);
  assert.deepEqual(R.labelMissing({ ...INFO, repack: true }, "th", "30/06/71"), []);
  assert.deepEqual(R.labelMissing({ ...INFO, warnEn: "" }, "en", ""), ["คำเตือน"]);
  assert.equal(R.normalizeExp("300671"), "30/06/71");
  assert.equal(R.normalizeExp("3-6-2571"), "03/06/71");
  assert.equal(R.validExp("30/06/71"), true);
});

test("ความยาวเกินถูกปฏิเสธ · AI ร่างถูกตัดตามความยาว", () => {
  assert.match(R.checkLabelInput({ warnTh: "ก".repeat(81) }).error, /ไม่เกิน 80/);
  assert.deepEqual(R.checkLabelInput({ indTh: "  ลดไข้  " }).value, { indTh: "ลดไข้" });
  assert.equal(R.parseLabelDraft({ indTh: "ก".repeat(100) }).indTh.length, 40);
  assert.deepEqual(R.formFromUnit("CAP"), { th: "ยาแคปซูล", en: "capsule" });
});

beforeEach(() => {
  ai.reset();
  resetDb({
    channels: [{ id: "line", type: "line" }],
    contacts: [{ id: "ct1", channel_id: "line", external_id: "U1", display_name: "John", language: "en" }],
    conversations: [{ id: "conv1", contact_id: "ct1", channel_id: "line" }],
    patient_links: [{ conversation_id: "conv1", hn: "000004821", role: "patient", patient_name: "John Smith", linked_at: "2026-11-01T00:00:00Z" }],
    his_visit_cache: [{ vn: "V1", hn: "000004821", patient_name: "JOHN SMITH", visit_date: "2026-12-21" }],
    his_visit_drug_cache: [{ vn: "V1", icode: "A1", drug_name: "Amoxicillin 500 mg", qty: 21, unit: "CAP" }, { vn: "V1", icode: "P1", drug_name: "PARACETAMOL 500 MG", qty: 20, unit: "TAB" }],
    hb_meds: [
      { id: "med-a", subject: "hn:000004821", name: "AMOXICILLIN 500 MG", icode: "A1", vn: "V1", dose: "1 เม็ด", method: "รับประทาน", meal: "after", times: ["08:00", "12:00", "18:00"], prn: false, alt_day: false, note: "รับประทานจนหมด", start_date: "2026-12-21", source: "clinic", active: true, created_at: "2026-12-21T03:00:00Z" },
      { id: "med-p", subject: "hn:000004821", name: "PARACETAMOL 500 MG", icode: "P1", vn: "V1", dose: "1 เม็ด", method: "รับประทาน", meal: null, times: [], prn: true, alt_day: false, note: null, start_date: "2026-12-21", source: "clinic", active: true, created_at: "2026-12-21T03:01:00Z" },
      { id: "med-self", subject: "hn:000004821", name: "VITAMIN C", icode: null, vn: null, dose: "1 เม็ด", method: "รับประทาน", meal: null, times: ["08:00"], prn: false, alt_day: false, note: null, start_date: "2026-12-21", source: "self", active: true, created_at: "2026-12-21T03:02:00Z" },
    ],
    hb_drug_labels: [{ icode: "P1", name: "PARACETAMOL 500 MG", th_name: "พาราเซตามอล", form_th: "ยาเม็ด", form_en: "tablet", ind_th: "บรรเทาปวด ลดไข้", ind_en: "Pain and fever", warn_th: "ห้ามเกิน 8 เม็ดต่อวัน", warn_en: "No more than 8 a day", repack: true, last_exp: "30/06/71", confirmed: true }],
  });
});

const AMOX = { thName: "อะม็อกซีซิลลิน", formTh: "ยาแคปซูล", formEn: "capsule", indTh: "ยาปฏิชีวนะ", indEn: "Antibiotic", warnTh: "แพ้ยาให้หยุดยา", warnEn: "Stop if allergic" };

test("เปิดฉลากทั้ง visit: ไม่รอ AI · ยาที่ยังไม่มีฉลากเป็น drafting ช่องว่าง · คนไข้ต่างชาติเริ่มที่อังกฤษ", async () => {
  ai.aiLog.byPrompt.push([/dispensing-label/, AMOX]);
  const s = await S.labelSheet("4821", { vn: "V1" });
  assert.equal(s.lang, "en");
  assert.equal(s.header.hn, "4821");
  assert.equal(s.header.patient, "JOHN SMITH");
  assert.match(s.header.address, /ทุ่งครุ/);
  assert.deepEqual(s.items.map((i) => i.med.id), ["med-a", "med-p"]);
  assert.equal(ai.aiLog.prompts.length, 0);
  const a = s.items[0];
  assert.equal(a.med.qty, 21);
  assert.equal(a.med.name, "AMOXICILLIN 500 MG");
  assert.equal(a.status, "drafting");
  assert.equal(a.info, null);
  assert.equal(s.items[1].status, "ready");
  assert.equal(s.items[1].info.confirmed, true);
  assert.equal(state.tables.hb_drug_labels.some((r) => r.icode === "A1"), false);
});

test("ร่างทีละยา: บันทึกเป็นร่างยังไม่ยืนยัน · AI ไม่เห็นข้อมูลคนไข้ · มีร่างแล้วไม่ร่างซ้ำ · เปิดอีกครั้งพร้อมใช้", async () => {
  ai.aiLog.byPrompt.push([/dispensing-label/, AMOX]);
  const r = await S.draftDrugLabel("A1");
  assert.equal(r.drafted, true);
  assert.equal(r.info.thName, "อะม็อกซีซิลลิน");
  assert.equal(r.info.confirmed, false);
  assert.match(ai.aiLog.prompts[0].user, /AMOXICILLIN 500 MG/);
  assert.match(ai.aiLog.prompts[0].user, /CAP/);
  assert.doesNotMatch(ai.aiLog.prompts[0].user, /JOHN|4821/);
  assert.equal(state.tables.hb_drug_labels.find((x) => x.icode === "A1").confirmed, false);
  const again = await S.draftDrugLabel("A1");
  assert.equal(again.drafted, false);
  assert.equal(again.info.thName, "อะม็อกซีซิลลิน");
  assert.equal(ai.aiLog.prompts.length, 1);
  const s = await S.labelSheet("4821", { vn: "V1" });
  assert.equal(s.items[0].status, "ready");
  assert.equal(s.items[0].info.thName, "อะม็อกซีซิลลิน");
  // ยาที่ยืนยันแล้วก็ไม่ร่างทับ
  assert.equal((await S.draftDrugLabel("P1")).info.thName, "พาราเซตามอล");
  assert.equal(ai.aiLog.prompts.length, 1);
});

test("เปิดหน้าต่างฉลากสองครั้งพร้อมกัน: เรียก AI ครั้งเดียว", async () => {
  ai.aiLog.byPrompt.push([/dispensing-label/, AMOX]);
  ai.aiLog.delayNext = 30;
  const [x, y] = await Promise.all([S.draftDrugLabel("A1"), S.draftDrugLabel("A1")]);
  assert.equal(ai.aiLog.prompts.length, 1);
  assert.equal(x.info.thName, "อะม็อกซีซิลลิน");
  assert.equal(y.info.thName, "อะม็อกซีซิลลิน");
  assert.equal(state.tables.hb_drug_labels.filter((r) => r.icode === "A1").length, 1);
});

test("AI ใช้ไม่ได้: คืนช่องว่างให้กรอกเอง (รูปแบบยาจากหน่วย) ไม่บันทึกร่าง", async () => {
  ai.calls.failNext = new Error("down");
  const r = await S.draftDrugLabel("A1");
  assert.equal(r.drafted, false);
  assert.equal(r.info.thName, "");
  assert.equal(r.info.formTh, "ยาแคปซูล");
  assert.equal(state.tables.hb_drug_labels.some((x) => x.icode === "A1"), false);
});

test("AI เกินเวลา: ช่องว่าง และไม่บันทึกร่างที่มาทีหลัง", async () => {
  ai.aiLog.byPrompt.push([/dispensing-label/, AMOX]);
  ai.aiLog.delayNext = 80;
  const r = await S.draftDrugLabel("A1", 20);
  assert.equal(r.drafted, false);
  assert.equal(r.info.thName, "");
  await new Promise((ok) => setTimeout(ok, 120));
  assert.equal(state.tables.hb_drug_labels.some((x) => x.icode === "A1"), false);
});

test("ร่างล่วงหน้าจากวิธีใช้ที่จำไว้: ยาที่ยังไม่เคยจ่ายก็ร่างได้ · รหัสยาที่ไม่มีในระบบ = ไม่พบ", async () => {
  state.tables.hb_drug_presets = [{ icode: "D9", name: "domperidone 10 mg", plan: {} }];
  ai.aiLog.byPrompt.push([/dispensing-label/, { ...AMOX, thName: "ดอมเพอริโดน" }]);
  const r = await S.draftDrugLabel("D9");
  assert.equal(r.drafted, true);
  assert.equal(state.tables.hb_drug_labels.find((x) => x.icode === "D9").name, "DOMPERIDONE 10 MG");
  await assert.rejects(S.draftDrugLabel("NOPE"), /ไม่พบยานี้/);
});

test("ภาษาเริ่มต้น: แชทของญาติที่เป็นภาษาอื่นไม่ทำให้ฉลากเป็นอังกฤษ", async () => {
  state.tables.patient_links[0].role = "relative";
  assert.equal((await S.labelSheet("4821", { vn: "V1" })).lang, "th");
});

test("ยืนยันข้อมูล: ต้องครบ ชื่อไทย รูปแบบ ข้อบ่งใช้ คำเตือน · บันทึก EXP ล่าสุดตอนพิมพ์", async () => {
  await assert.rejects(S.saveDrugLabel("staff-1", "A1", { thName: "อะม็อกซีซิลลิน" }, true), /รูปแบบยา/);
  const info = await S.saveDrugLabel("staff-1", "A1", { thName: "อะม็อกซีซิลลิน", formTh: "ยาแคปซูล", indTh: "ยาปฏิชีวนะ", warnTh: "แพ้ยาให้หยุดยา" }, true);
  assert.equal(info.confirmed, true);
  assert.equal(info.name, "AMOXICILLIN 500 MG");
  await assert.rejects(S.saveDrugLabel("staff-1", "A1", { lastExp: "99/99/99" }, false), /วว\/ดด\/ปป/);
  await S.logLabelPrint("staff-1", "4821", { ids: ["med-a", "med-p"], vn: "V1", lang: "en", exps: { P1: "310772" } });
  assert.equal(state.tables.hb_drug_labels.find((r) => r.icode === "P1").last_exp, "31/07/72");
  const log = state.tables.hb_label_prints.at(-1);
  assert.deepEqual([log.hn, log.vn, log.lang, log.med_ids], ["000004821", "V1", "en", ["med-a", "med-p"]]);
});

test("ไม่มียาที่บันทึกว่าจ่ายจริง = พิมพ์ไม่ได้ · ยาที่คนไข้บันทึกเองไม่ขึ้นฉลาก", async () => {
  await assert.rejects(S.labelSheet("4821", { ids: ["med-self"] }), /ยังไม่มียาที่บันทึกว่าจ่ายจริง/);
  await assert.rejects(S.labelSheet("4821", { vn: "V9" }), /ยังไม่มียา/);
});

test("EXP จากระบบยา: แปลงเป็น พ.ศ. และพิมพ์บนฉลากแม้ไม่ได้แบ่งบรรจุ", async () => {
  const E = await import("../src/lib/drug-expiry.ts");
  assert.equal(E.expFromIso("2028-06-30"), "30/06/71");
  assert.equal(R.labelView(MED, INFO, HEADER, "th", "30/06/71").expText, "EXP 30/06/71");
  assert.equal(R.labelView(MED, INFO, HEADER, "en", "30/06/71").expText, "EXP 30/06/2028");
  assert.equal(R.labelView(MED, { ...INFO, repack: true }, HEADER, "th", "").expText, "EXP __/__/__");
  // ยังไม่ได้ตั้ง token = ไม่เรียกระบบยา คืนว่าง (ฉลากยังพิมพ์ได้)
  delete process.env.RCPT_PATIENT_TOKEN;
  assert.equal((await E.drugExpiries(["A1"])).size, 0);
});
