// สมุดสุขภาพ ฝั่งเจ้าหน้าที่: คำนวณวันจากจำนวนยา · รายการรอบันทึกยา · บันทึกยาจาก visit · กล่องในแชท · ตั้งค่า · npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const R = await import("../src/lib/health-book-staff-rules.ts");
const S = await import("../src/lib/health-book-staff.ts");
const P = await import("../src/lib/health-book-store.ts");

const NOW = Date.parse("2026-12-17T05:30:00Z"); // 12:30 เวลาไทย
const STAFF = "staff-1";

beforeEach(() => {
  resetDb({
    channels: [{ id: "line", type: "line" }, { id: "fb", type: "facebook" }],
    contacts: [{ id: "ct1", channel_id: "line", external_id: "U1", display_name: "Somjai", hn: "000005077" }, { id: "ct3", channel_id: "fb", external_id: "F1", display_name: "FB" }],
    conversations: [{ id: "conv1", contact_id: "ct1", channel_id: "line" }, { id: "conv3", contact_id: "ct3", channel_id: "fb" }],
    patient_links: [
      { conversation_id: "conv1", hn: "000005077", role: "patient", patient_name: "สมใจ รักดี", linked_at: "2026-11-01T00:00:00Z" },
      { conversation_id: "conv3", hn: "000006000", role: "patient", patient_name: "ทาง FB", linked_at: "2026-11-01T00:00:00Z" },
    ],
    his_visit_cache: [
      { vn: "V1", hn: "000005077", patient_name: "สมใจ รักดี", visit_date: "2026-12-17", visit_time: "09:42", doctor_name: "นพ.วิทยา", diagnosis: "J029 Acute pharyngitis", age_y: 58, rights: "บัตรทอง" },
      { vn: "V2", hn: "000006000", patient_name: "ทาง FB", visit_date: "2026-12-17", visit_time: "10:00", doctor_name: "นพ.วิทยา" },
      { vn: "V3", hn: "000005077", patient_name: "สมใจ รักดี", visit_date: "2026-12-16", visit_time: "08:00", doctor_name: "พญ.สุดา" },
    ],
    his_visit_drug_cache: [
      { vn: "V1", icode: "A1", drug_name: "Amoxicillin 500 mg", qty: 21, unit: "CAP", usage_text: "รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง หลังอาหาร เช้า กลางวัน เย็น", visit_date: "2026-12-17" },
      { vn: "V1", icode: "P1", drug_name: "PARACETAMOL 500 MG", qty: 10, unit: "TAB", usage_text: null, visit_date: "2026-12-17" },
      { vn: "V1", icode: "VX", drug_name: "RABIES VACCINE", qty: 1, unit: "VIAL", usage_text: null, visit_date: "2026-12-17" },
      { vn: "V2", icode: "P1", drug_name: "PARACETAMOL 500 MG", qty: 10, unit: "TAB", usage_text: null, visit_date: "2026-12-17" },
      { vn: "V3", icode: "VX", drug_name: "RABIES VACCINE", qty: 1, unit: "VIAL", usage_text: null, visit_date: "2026-12-16" },
    ],
    settings: [{ key: "health_book_vaccine_codes", value: [{ icode: "VX", name: "พิษสุนัขบ้า" }] }],
    hb_people: [], hb_meds: [], hb_med_logs: [], hb_vitals: [], hb_vaccines: [], hb_prefs: [], hb_visit_reviews: [],
    his_patient_cache: [], patients: [], lab_results: [], appointments: [], user_preferences: [],
  });
});

test("จำนวนวันจากจำนวนที่จ่าย: 21 CAP ÷ (1 เม็ด × วันละ 3) = 7 วัน ถึง 23 ธ.ค. · ยาน้ำคำนวณไม่ได้ · ครึ่งเม็ด", () => {
  assert.equal(R.autoDays(21, "CAP", "1 เม็ด", 3), 7);
  assert.equal(R.autoDays(10, "TAB", "1 เม็ด", 3), 4, "ปัดขึ้น");
  assert.equal(R.autoDays(10, "TAB", "1/2 เม็ด", 2), 10);
  assert.equal(R.autoDays(60, "ML", "5 มล.", 3), null);
  assert.equal(R.autoDays(21, "CAP", "", 3), null);
  assert.equal(R.endDateOf("2026-12-17", 7), "2026-12-23");
  assert.equal(R.endDateOf("2026-12-17", null), null);
  assert.equal(R.daysNote({ qty: 21, unit: "CAP", dose: "1 เม็ด", times: 3, days: 7, start: "2026-12-17", auto: true }),
    "21 CAP ÷ วันละ 3 ครั้ง = 7 วัน · รับประทานถึง พ. 23 ธ.ค. 2569 · ยาที่ใช้ต่อเนื่อง ให้เว้นจำนวนวันว่างไว้");
  assert.match(R.daysNote({ qty: null, unit: null, dose: "1 เม็ด", times: 1, days: null, start: "2026-12-17", auto: false }), /^ใช้ต่อเนื่อง/);
});

test("ค่าตั้งต้นจากวิธีใช้ใน iService (อ่านไม่ออก = เว้นว่าง)", () => {
  assert.deepEqual(R.guessPlan("รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง หลังอาหาร เช้า กลางวัน เย็น", "CAP"), { dose: "1 เม็ด", meal: "after", times: ["08:00", "12:00", "18:00"] });
  assert.deepEqual(R.guessPlan("ครั้งละ 2 เม็ด วันละ 2 ครั้ง ก่อนอาหาร", "TAB"), { dose: "2 เม็ด", meal: "before", times: ["08:00", "18:00"] });
  assert.deepEqual(R.guessPlan("รับประทานครั้งละ ครึ่ง เม็ด ก่อนนอน", "TAB"), { dose: "1/2 เม็ด", meal: null, times: ["21:00"] });
  assert.deepEqual(R.guessPlan(null, "TAB"), { dose: "1 เม็ด", meal: null, times: [] });
  assert.deepEqual(R.guessPlan(null, "BOT"), { dose: "", meal: null, times: [] });
});

test("รับประทานยาครบ: นับเฉพาะมื้อที่ถึงเวลาแล้ว · บอกมื้อที่ขาดล่าสุด", () => {
  const med = { id: "m1", name: "X", dose: "1", times: ["08:00", "18:00"], meal: "after", start_date: "2026-12-16", end_date: null, active: true };
  const logs = [{ med_id: "m1", day: "2026-12-16", slot: "08:00" }, { med_id: "m1", day: "2026-12-17", slot: "08:00" }];
  const a = R.adherence([med], logs, "2026-12-17", "12:30");
  assert.equal(a.expected, 3, "16 ธ.ค. 2 มื้อ + วันนี้ 08:00 (18:00 ยังไม่ถึง)");
  assert.equal(a.taken, 2);
  assert.equal(a.pct, 67);
  assert.deepEqual(a.lastMissed, { day: "2026-12-16", slot: "18:00" });
  assert.equal(R.adherence([], [], "2026-12-17", "12:30").pct, null);
});

test("รอบันทึกยา: เฉพาะคนไข้ที่ผูกแชท LINE · ไม่นับ visit ที่มีแต่วัคซีน · ยาชื่อตัวใหญ่ · ซ่อนวัคซีนจากรายการยา", async () => {
  const r = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(r.date, "2026-12-17");
  assert.deepEqual(r.rows.map((x) => x.vn), ["V1"], "V2 ผูกแชท Facebook · V3 มีแต่วัคซีนและเป็นเมื่อวาน");
  assert.deepEqual(r.rows[0].drugs, ["AMOXICILLIN 500 MG", "PARACETAMOL 500 MG"]);
  assert.equal(r.rows[0].review, null);
  assert.equal(r.summary.waitToday, 1);
  assert.equal(await S.hbWaitCount(NOW), 1);
});

test("บันทึกยาจาก visit: เริ่มวันที่มาตรวจ · คำนวณวันสุดท้าย · ปิดงานเมื่อบันทึกตัวสุดท้าย · คนไข้เห็นในสมุดทันที · ไม่ส่ง LINE", async () => {
  const m = await S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "A1", dose: "1 เม็ด", meal: "after", times: ["18:00", "08:00", "12:00"], days: 7 });
  assert.equal(m.name, "AMOXICILLIN 500 MG");
  assert.equal(m.start, "2026-12-17");
  assert.equal(m.end, "2026-12-23");
  assert.deepEqual(m.times, ["08:00", "12:00", "18:00"]);
  assert.equal(m.source, "clinic");
  assert.equal(m.remind, false, "เตือน LINE คนไข้เปิดเอง");
  assert.equal(state.tables.hb_visit_reviews.length, 0, "ยังไม่ใช่ตัวสุดท้าย");
  await S.recordVisitMed(STAFF, "000005077", { vn: "V1", icode: "P1", dose: "1 เม็ด", meal: "after", times: ["08:00"], days: null, last: true });
  assert.deepEqual(state.tables.hb_visit_reviews.map((x) => [x.vn, x.status, x.med_count]), [["V1", "recorded", 2]]);
  // บันทึกซ้ำตัวเดิม = แก้ ไม่ซ้ำ
  await S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "A1", dose: "2 เม็ด", meal: "after", times: ["08:00"], days: 3, last: true });
  assert.equal(state.tables.hb_meds.length, 2);
  const list = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(R.reviewLabel(list.rows[0].review), "บันทึกแล้ว 2 รายการ");
  assert.equal(list.summary.waitToday, 0);
  // สมุดของคนไข้ (LIFF)
  const meds = await P.medsData("U1", "hn:000005077", NOW);
  assert.ok(JSON.stringify(meds).includes("AMOXICILLIN 500 MG"));
});

test("บันทึกยา: visit ของคนอื่น / วัคซีน / ไม่เลือกเวลา = ไม่ได้", async () => {
  await assert.rejects(S.recordVisitMed(STAFF, "5077", { vn: "V2", icode: "P1", times: ["08:00"] }), (e) => e.status === 404);
  await assert.rejects(S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "VX", times: ["08:00"] }), /วัคซีน/);
  await assert.rejects(S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "A1", times: [] }), /เวลารับประทาน/);
  await assert.rejects(S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "A1", times: ["08:00"], days: 0 }), /จำนวนวัน/);
  assert.equal(state.tables.hb_meds.length, 0);
});

test("ไม่มียาที่ต้องบันทึก → ปิดงาน · แก้ = กลับมารอบันทึก", async () => {
  await S.markNoMeds(STAFF, "5077", "V1");
  let r = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(R.reviewLabel(r.rows[0].review), "ไม่มียาที่ต้องบันทึก");
  await S.reopenVisit("5077", "V1");
  r = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(r.rows[0].review, null);
});

test("แก้ยา: ยาที่คนไข้บันทึกเองแก้ไม่ได้ · หยุดยาแล้วหายจากสมุด", async () => {
  state.tables.hb_meds.push({ id: "self1", subject: "hn:000005077", name: "VITAMIN D", dose: "1 เม็ด", times: ["08:00"], meal: "after", start_date: "2026-12-01", end_date: null, source: "self", remind: true, active: true });
  await assert.rejects(S.updateStaffMed(STAFF, "5077", { id: "self1", times: ["08:00"] }), (e) => e.status === 403);
  const m = await S.addStaffMed(STAFF, "5077", { name: "metformin 500 mg", dose: "1 เม็ด", meal: "after", times: ["08:00", "18:00"] }, NOW);
  assert.equal(m.name, "METFORMIN 500 MG");
  assert.equal(m.end, null, "ใช้ต่อเนื่อง");
  await S.updateStaffMed(STAFF, "5077", { id: m.id, stop: true });
  const b = await S.patientBook("5077", NOW);
  assert.deepEqual(b.meds.map((x) => x.name), ["VITAMIN D"]);
});

test("สมุดของคนไข้: บัญชี LINE · visit ที่รอ · วัคซีนในรายการยาเป็นแค่ป้าย", async () => {
  const b = await S.patientBook("5077", NOW);
  assert.equal(b.name, "สมใจ รักดี");
  assert.equal(b.age, 58);
  assert.deepEqual(b.accounts, [{ conversationId: "conv1", role: "patient", name: "Somjai" }]);
  assert.deepEqual(b.visits.map((v) => [v.vn, v.pending]), [["V1", true]], "V3 มีแต่วัคซีน ไม่ใช่งานบันทึกยา");
  assert.equal(b.visits[0].lines.find((l) => l.icode === "VX").vaccine, true);
  await assert.rejects(S.patientBook("abc", NOW), (e) => e.status === 404);
});

test("กล่องในแชท: เฉพาะแชท LINE ที่ผูก HN · ความดันสูงขึ้นเตือน · จำการพับ", async () => {
  assert.equal(await S.panelData(STAFF, "conv3", NOW), null, "แชท Facebook ไม่มีสมุด");
  state.tables.hb_vitals.push(
    { id: "v1", subject: "hn:000005077", kind: "bp", sys: 128, dia: 82, measured_at: "2026-12-17T00:40:00Z", source: "self" },
    { id: "v2", subject: "hn:000005077", kind: "bp", sys: 141, dia: 90, measured_at: "2026-12-16T13:10:00Z", source: "self" },
    { id: "v3", subject: "hn:000005077", kind: "bp", sys: 138, dia: 86, measured_at: "2026-12-15T13:10:00Z", source: "self" },
  );
  let d = await S.panelData(STAFF, "conv1", NOW);
  assert.equal(d.pending, 1);
  assert.deepEqual([d.alert.value, d.alert.label, d.alert.count7], ["141/90", "สูง", 2]);
  assert.equal(d.bp.value, "128/82");
  assert.equal(d.bp.avg7, "136/86");
  assert.equal(d.collapsed, false);
  await S.setPanelCollapsed(STAFF, true);
  d = await S.panelData(STAFF, "conv1", NOW);
  assert.equal(d.collapsed, true);
});

test("ตั้งค่า: เกณฑ์ต้องเรียงถูก · รหัสวัคซีนไม่ซ้ำ", async () => {
  const s = await S.hbSettings();
  await assert.rejects(S.saveHbSettings({ thresholds: { ...s.thresholds, sugar: { ...s.thresholds.sugar, beforeMax: 200 } } }), /เรียง/);
  await assert.rejects(S.saveHbSettings({ thresholds: { ...s.thresholds, bpHome: { ...s.thresholds.bpHome, veryHighSys: 120 } } }), /สูงมาก/);
  const out = await S.saveHbSettings({ vaccineCodes: [{ icode: "1001231", name: " พิษสุนัขบ้า  (IM) " }, { icode: "1001231", name: "ซ้ำ" }, { icode: "", name: "ไม่มีรหัส" }] });
  assert.deepEqual(out.vaccineCodes, [{ icode: "1001231", name: "พิษสุนัขบ้า (IM)" }]);
});
