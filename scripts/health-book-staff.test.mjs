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
    hb_people: [], hb_meds: [], hb_med_logs: [], hb_vitals: [], hb_vaccines: [], hb_prefs: [], hb_visit_reviews: [], hb_vaccine_reviews: [], hb_drug_presets: [], hb_med_requests: [],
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
    "21 CAP ÷ วันละ 3 ครั้ง = 7 วัน · ใช้ถึง พ. 23/12/69 · ยาที่ใช้ต่อเนื่อง ให้เว้นจำนวนวันว่างไว้");
  assert.equal(R.autoDays(14, "TAB", "1 เม็ด", 1, { altDay: true }), 27, "วันเว้นวัน 14 เม็ด = 14 วันที่กิน ช่วง 27 วัน");
  assert.equal(R.autoDays(10, "TAB", "1 เม็ด", 1, { prn: true }), null, "เมื่อมีอาการ ไม่คำนวณวัน");
  assert.match(R.daysNote({ qty: null, unit: null, dose: "1 เม็ด", times: 1, days: null, start: "2026-12-17", auto: false }), /^ใช้ต่อเนื่อง/);
});

test("ค่าตั้งต้นจากวิธีใช้ใน iService (อ่านไม่ออก = ค่าเริ่มต้น)", () => {
  const pick = (p) => ({ dose: p.dose, meal: p.meal, times: p.times, prn: p.prn });
  assert.deepEqual(pick(R.guessPlan("รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง หลังอาหาร เช้า กลางวัน เย็น", "CAP")), { dose: "1 เม็ด", meal: "after", times: ["08:00", "12:00", "18:00"], prn: false });
  assert.deepEqual(pick(R.guessPlan("ครั้งละ 2 เม็ด วันละ 2 ครั้ง ก่อนอาหาร", "TAB")), { dose: "2 เม็ด", meal: "before", times: ["08:00", "18:00"], prn: false });
  assert.deepEqual(pick(R.guessPlan("ครั้งละ 1 เม็ด เวลาปวดหรือมีไข้", "TAB")), { dose: "1 เม็ด", meal: null, times: [], prn: true });
  assert.deepEqual(pick(R.guessPlan(null, "TAB")), { dose: "1 เม็ด", meal: "after", times: [], prn: false });
  assert.deepEqual(pick(R.guessPlan(null, "BOT")), { dose: "", meal: "after", times: [], prn: false });
});

test("รหัสวิธีใช้แบบเทเลเมด", () => {
  const u = (code, unit) => { const p = R.decodeUsageCode(code, unit); return p && R.usageText(p); };
  assert.equal(u("13pt"), "1 เม็ด หลังอาหาร เช้า กลางวัน เย็น");
  assert.equal(u("1/2 1a"), "ครึ่ง เม็ด ก่อนอาหาร เช้า");
  assert.equal(u("11h"), "1 เม็ด ก่อนนอน");
  assert.equal(u("11pad"), "1 เม็ด หลังอาหาร เช้า วันเว้นวัน");
  assert.equal(u("23ps"), "2 ช้อนชา หลังอาหาร เช้า กลางวัน เย็น");
  assert.equal(u("edb4"), "หยอดตาทั้ง 2 ข้าง 1-2 หยด เช้า กลางวัน เย็น ก่อนนอน");
  assert.equal(u("edr2hs"), "หยอดตาขวา 1-2 หยด ก่อนนอน");
  assert.equal(u("eal3"), "หยอดหูซ้าย 1-2 หยด เช้า กลางวัน เย็น");
  assert.equal(u("ap2"), "ทาบางๆ เฉพาะที่ เช้า เย็น");
  assert.equal(u("ns22"), "พ่นจมูก 2 ข้าง เช้า เย็น");
  assert.equal(u("mdi2x2"), "สูดพ่น 2 ที เช้า เย็น");
  assert.equal(u("1prn", "TAB"), "1 เม็ด เมื่อมีอาการ");
  assert.equal(u("troche"), "อม 1 เม็ด เมื่อมีอาการ");
  assert.equal(R.decodeUsageCode("xyz"), null);
  assert.deepEqual(R.splitMethod("หยอดตาขวา"), { method: "หยอดตา", side: "ขวา" });
  assert.equal(R.joinMethod("พ่นจมูก", "1 ข้าง"), "พ่นจมูก 1 ข้าง");
});

test("ข้อความจาก iService: ตัดเครื่องหมายไทยที่ลอย (ฺฺJAR → JAR) ไม่แตะคำไทยปกติ", async () => {
  const H = await import("../src/lib/health-book-rules.ts");
  assert.equal(H.cleanHisText("\u0E3A\u0E3AJAR"), "JAR");
  assert.equal(H.cleanHisText("ขี้ผึ้ง กระปุก"), "ขี้ผึ้ง กระปุก");
  assert.equal(H.normalizeDrugName("\u0E3Acream  x"), "CREAM X");
});

test("ยาใช้เมื่อมีอาการไม่มีมื้อ ไม่นับ % · วันเว้นวันขึ้นเฉพาะวันที่ต้องกิน", async () => {
  const H = await import("../src/lib/health-book-rules.ts");
  const base = { id: "m", name: "X", dose: "1", times: ["08:00"], meal: "after", start_date: "2026-12-15", end_date: null, active: true };
  assert.equal(H.medDueOn({ ...base, prn: true }, "2026-12-17"), false);
  assert.equal(H.medDueOn({ ...base, alt_day: true }, "2026-12-17"), true);
  assert.equal(H.medDueOn({ ...base, alt_day: true }, "2026-12-16"), false);
  assert.equal(R.adherence([{ ...base, prn: true }], [], "2026-12-17", "12:00").pct, null);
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

test("รอบันทึกยา: ทุกคน (ไม่มี LINE ก็ขึ้น ติดป้าย line=false) · ไม่นับ visit ที่มีแต่วัคซีน · ยาชื่อตัวใหญ่ · ซ่อนวัคซีนจากรายการยา", async () => {
  const r = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(r.from, "2026-11-18", "ย้อนหลัง 30 วัน");
  assert.deepEqual(r.rows.map((x) => x.vn).sort(), ["V1", "V2"], "V2 ผูกแค่ Facebook ก็ขึ้น · V3 มีแต่วัคซีน");
  const v1 = r.rows.find((x) => x.vn === "V1"), v2 = r.rows.find((x) => x.vn === "V2");
  assert.deepEqual(v1.drugs, ["AMOXICILLIN 500 MG", "PARACETAMOL 500 MG"]);
  assert.equal(v1.review, null);
  assert.deepEqual([v1.line, v2.line], [true, false], "ผูก LINE = ได้เตือนกินยา · Facebook = ไม่มี LINE");
  assert.equal(r.summary.waitMeds, 2);
  assert.equal(r.summary.waitVax, 2, "V1 วันนี้ + V3 เมื่อวาน");
  assert.equal(await S.hbWaitCount(NOW), 3, "เมนูนับทั้งยาและวัคซีนที่รอบันทึก");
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
  assert.equal(R.reviewLabel(list.rows.find((x) => x.vn === "V1").review), "รอพิมพ์ฉลาก");
  assert.equal(R.reviewLabel(null), "รอบันทึก");
  assert.equal(R.reviewLabel({ status: "recorded", count: 2, printed: 2 }), "พิมพ์แล้ว 2 ครั้ง");
  assert.equal(list.summary.waitMeds, 1, "เหลือ V2 (ไม่มี LINE)");
  // สมุดของคนไข้ (LIFF)
  const meds = await P.medsData("U1", "hn:000005077", NOW);
  assert.ok(JSON.stringify(meds).includes("AMOXICILLIN 500 MG"));
});

test("บันทึกยา: visit ของคนอื่น / วัคซีน / ไม่เลือกเวลา = ไม่ได้", async () => {
  await assert.rejects(S.recordVisitMed(STAFF, "5077", { vn: "V2", icode: "P1", times: ["08:00"] }), (e) => e.status === 404);
  await assert.rejects(S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "VX", times: ["08:00"] }), /วัคซีน/);
  await assert.rejects(S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "A1", times: [] }), /เวลาใช้ยา/);
  await assert.rejects(S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "A1", times: ["08:00"], days: 0 }), /จำนวนวัน/);
  assert.equal(state.tables.hb_meds.length, 0);
});

test("ไม่มียาที่ต้องบันทึก → ปิดงาน · แก้ = กลับมารอบันทึก", async () => {
  await S.markNoMeds(STAFF, "5077", "V1");
  let r = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(R.reviewLabel(r.rows.find((x) => x.vn === "V1").review), "ไม่มียาที่ต้องบันทึก");
  await S.reopenVisit("5077", "V1");
  r = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(r.rows.find((x) => x.vn === "V1").review, null);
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
  assert.deepEqual(b.visits.map((v) => [v.vn, v.pending]), [["V1", true], ["V3", false]], "V3 มีแต่วัคซีน: แสดงเพื่อบันทึกวัคซีน ไม่ใช่งานบันทึกยา");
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

test("วิธีใช้แบบใหม่: บันทึกวิธีใช้ คำแนะนำ เมื่อมีอาการ · จำวิธีใช้ของยาไว้เติมครั้งหน้า", async () => {
  const m = await S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "P1", dose: "1 เม็ด", method: "รับประทาน", meal: "after", prn: true, times: ["08:00"], note: "ห่างกัน 4–6 ชั่วโมง", days: 5, last: true });
  assert.equal(m.prn, true);
  assert.deepEqual(m.times, [], "เมื่อมีอาการ ไม่มีเวลา");
  assert.equal(m.usage, "1 เม็ด หลังอาหาร เมื่อมีอาการ");
  assert.equal(m.note, "ห่างกัน 4–6 ชั่วโมง");
  assert.equal(state.tables.hb_drug_presets[0].icode, "P1");
  // visit ใหม่ของยาเดิม: ได้วิธีใช้ที่จำไว้
  state.tables.his_visit_cache.push({ vn: "V9", hn: "000005077", patient_name: "สมใจ รักดี", visit_date: "2026-12-17", visit_time: "15:00", doctor_name: "นพ.วิทยา" });
  state.tables.his_visit_drug_cache.push({ vn: "V9", icode: "P1", drug_name: "PARACETAMOL 500 MG", qty: 10, unit: "TAB", usage_text: null, visit_date: "2026-12-17" });
  const b = await S.patientBook("5077", NOW);
  assert.equal(b.visits.find((v) => v.vn === "V9").lines[0].usage, null, "ยังไม่มีจาก EHP");
  // หมอสั่งใน EHP CiS (ส่วนขยายส่งมา): รายการยาของ visit ได้วิธีใช้ตามที่หมอสั่ง
  state.tables.his_rx_usage = [{ hn: "000005077", visit_date: "2026-12-17", visit_time: "15:00", drug_key: "PARACETAMOL 500 MG TAB", drug_name: "PARACETAMOL 500 MG TAB", usage_text: "รับประทาน ครั้งละ 1 เม็ด เมื่อมีไข้", qty: "10" }];
  const bRx = await S.patientBook("5077", NOW);
  assert.equal(bRx.visits.find((v) => v.vn === "V9").lines[0].usage, "รับประทาน ครั้งละ 1 เม็ด เมื่อมีไข้");
  state.tables.his_rx_usage = [];
  assert.equal(b.presets.P1.prn, true);
  assert.equal(b.presets.P1.note, "ห่างกัน 4–6 ชั่วโมง");
  // คนนี้ได้ยานี้แล้ว: ครั้งหน้าเติมจากของคนนี้ (personPlans) · แก้ของคนนี้แล้ว preset ไม่เปลี่ยน
  assert.equal(b.personPlans.P1.note, "ห่างกัน 4–6 ชั่วโมง");
  assert.equal(b.personPlans.P1.on, "2026-12-17");
  await S.recordVisitMed(STAFF, "5077", { vn: "V9", icode: "P1", dose: "2 เม็ด", method: "รับประทาน", meal: "after", prn: true, times: [], note: "", days: 3, last: true });
  assert.equal(state.tables.hb_drug_presets.length, 1);
  assert.equal(state.tables.hb_drug_presets[0].plan.dose, "1 เม็ด", "preset เดิมไม่ถูกทับ");
  state.tables.his_visit_cache.push({ vn: "V10", hn: "000005077", patient_name: "สมใจ รักดี", visit_date: "2026-12-19", visit_time: "09:00", doctor_name: "นพ.วิทยา" });
  state.tables.his_visit_drug_cache.push({ vn: "V10", icode: "P1", drug_name: "PARACETAMOL 500 MG", qty: 10, unit: "TAB", usage_text: null, visit_date: "2026-12-19" });
  const b2 = await S.patientBook("5077", NOW + 3 * 86400_000);
  // ไม่ได้รับวิธีใช้จาก EHP: รอบันทึก · ช่องเติมจากที่คนนี้ได้ครั้งล่าสุด
  assert.equal(b2.visits.find((v) => v.vn === "V10").review, null);
  assert.equal(b2.personPlans.P1.dose, "2 เม็ด", "จำของคนนี้ครั้งล่าสุด");
  assert.equal(b2.presets.P1.dose, "1 เม็ด");
  const eye = await S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "C1", dose: "1-2 หยด", method: "หยอดตาขวา", meal: "after", times: ["08:00", "18:00"] }).catch((e) => e);
  assert.ok(eye instanceof Error, "C1 ไม่อยู่ใน visit นี้");
});

test("ยาใช้เมื่อมีอาการ (สมุดคนไข้): กดใช้ได้หลายครั้ง · ยกเลิกครั้งล่าสุดได้ · ไม่อยู่ในมื้อยา", async () => {
  state.tables.hb_meds.push({ id: "prn1", subject: "hn:000005077", name: "PARACETAMOL 500 MG", dose: "1 เม็ด", times: [], meal: null, start_date: "2026-12-16", end_date: null, source: "clinic", remind: false, active: true, prn: true, created_at: "1" });
  let d = await P.usePrn("U1", { medId: "prn1" }, NOW);
  d = await P.usePrn("U1", { medId: "prn1" }, NOW + 3 * 3600_000);
  const m = d.meds.find((x) => x.id === "prn1");
  assert.deepEqual(m.usedToday, ["12:30", "15:30"]);
  assert.equal(d.slots.length, 0);
  d = await P.usePrn("U1", { medId: "prn1", undo: true }, NOW + 3 * 3600_000);
  assert.deepEqual(d.meds.find((x) => x.id === "prn1").usedToday, ["12:30"]);
});

test("คนไข้ทั้งหมด: เรียงตามหัวคอลัมน์ · ค่าเริ่มต้นใช้สมุดล่าสุด", async () => {
  state.tables.patient_links.push({ conversation_id: "conv1", hn: "000001000", role: "relative", patient_name: "นาย กมล ก่อน", linked_at: "2026-10-01T00:00:00Z" });
  state.tables.hb_vitals.push({ id: "v", subject: "hn:000001000", kind: "bp", sys: 120, dia: 80, measured_at: "2026-12-17T01:00:00Z", created_at: "2026-12-17T01:00:00Z", source: "self" });
  const names = async (o) => (await S.listBook({ tab: "all", ...o }, NOW)).rows.map((r) => r.name);
  assert.deepEqual(await names({}), ["นาย กมล ก่อน", "สมใจ รักดี"], "ใช้สมุดล่าสุดก่อน");
  assert.deepEqual(await names({ sort: "linked" }), ["สมใจ รักดี", "นาย กมล ก่อน"]);
  assert.deepEqual(await names({ sort: "name" }), ["นาย กมล ก่อน", "สมใจ รักดี"], "ไม่นับคำนำหน้า");
  assert.deepEqual(await names({ sort: "hn", dir: "desc" }), ["สมใจ รักดี", "นาย กมล ก่อน"]);
  assert.equal((await S.listBook({ tab: "all", size: 1 }, NOW)).pageSize, 5, "อย่างน้อย 5 แถวต่อหน้า");
  assert.equal((await S.listBook({ tab: "all", size: 99 }, NOW)).pageSize, 40, "ไม่เกิน 40");
});

test("บันทึกเอง: ชื่อ LINE จากแชท · แผงข้อมูล · ผูก HN แล้วย้ายข้อมูลไปอยู่กับ HN", async () => {
  state.tables.contacts.push({ id: "ct9", channel_id: "line", external_id: "U9", display_name: "Yam Jaidee", avatar_url: "https://x/a.jpg" });
  state.tables.conversations.push({ id: "conv9", contact_id: "ct9", channel_id: "line" });
  state.tables.hb_people.push({ id: "p9", line_user_id: "U9", name: "yam", relation: "self", created_at: "2026-12-10T00:00:00Z" }, { id: "p10", line_user_id: "U9", name: "ใบเตย", relation: "child", created_at: "2026-12-11T00:00:00Z" });
  state.tables.hb_meds.push({ id: "sm", subject: "p:p9", name: "VITAMIN C", dose: "1 เม็ด", times: ["08:00"], meal: "after", start_date: "2026-12-10", end_date: null, source: "self", remind: false, active: true, created_at: "1", updated_at: "2026-12-10T00:00:00Z" });
  state.tables.hb_vitals.push({ id: "sv", subject: "p:p9", kind: "bp", sys: 130, dia: 80, measured_at: "2026-12-16T00:00:00Z", created_at: "2026-12-16T00:00:00Z", source: "self" });
  state.tables.hb_prefs.push({ line_user_id: "U9", active_subject: "p:p9" });
  const list = await S.listBook({ tab: "self" }, NOW);
  const row = list.rows.find((r) => r.id === "p9");
  assert.equal(row.owner, "Yam Jaidee");
  assert.equal(row.inChat, true);
  const d = await S.selfPersonDetail("p9", NOW);
  assert.equal(d.line.conversationId, "conv9");
  assert.equal(d.people.length, 2);
  assert.equal(d.meds[0].name, "VITAMIN C");
  const M = await import("../src/lib/health-book-merge.ts");
  assert.equal(await M.mergeSelfBookIntoHn("U9", "7777"), 1);
  assert.equal(state.tables.hb_meds.find((m) => m.id === "sm").subject, "hn:000007777");
  assert.equal(state.tables.hb_vitals.find((v) => v.id === "sv").subject, "hn:000007777");
  assert.equal(state.tables.hb_prefs[0].active_subject, "hn:000007777");
  assert.deepEqual(state.tables.hb_people.filter((p) => p.line_user_id === "U9").map((p) => p.id), ["p10"], "สมุดของลูกไม่แตะ");
});

test("สมุดคนไข้ (เจ้าหน้าที่): ผลแล็บทุกรายการที่มีไฟล์ รวมผลที่ไม่ได้ส่ง LINE", async () => {
  state.tables.lab_results.push(
    { id: "L1", patient_id: "000005077", order_datetime: "2026-12-16T03:00:00Z", notified_at: null, notify_status: "unreachable", pdf_path: "x.pdf" },
    { id: "L2", patient_id: "000005077", order_datetime: "2026-12-17T03:00:00Z", notified_at: null, notify_status: "pending", pdf_path: null },
  );
  const b = await S.patientBook("5077", NOW);
  assert.deepEqual(b.labs.map((l) => [l.id, l.notifiedAt]), [["L1", null]]);
});

test("รอบันทึกวัคซีน: เหมือนหน้ายา · เติมค่าให้ · เจ้าหน้าที่บันทึกเอง · ไม่บันทึก/แก้ได้ · ชื่อมีคำว่า VACCINE รู้เองแม้ไม่มีรหัส", async () => {
  state.tables.appointments.push({ id: "a1", hn: "000005077", appoint_date: "2026-12-20", purpose: "วัคซีนพิษสุนัขบ้า เข็ม 2", status: "scheduled" });
  let r = await S.listBook({ tab: "vaccine" }, NOW);
  assert.deepEqual(r.rows.map((x) => [x.vn, x.vaccines, x.review]), [["V1", ["RABIES VACCINE"], null], ["V3", ["RABIES VACCINE"], null]], "ทุก visit 30 วัน วันล่าสุดก่อน");
  r = await S.listBook({ tab: "vaccine", sort: "date", dir: "asc" }, NOW);
  assert.deepEqual(r.rows.map((x) => x.vn), ["V3", "V1"], "กดหัวคอลัมน์เรียงเก่าก่อนได้");
  const b = await S.patientBook("5077", NOW);
  const x = b.visits.find((v) => v.vn === "V1").vax[0];
  assert.deepEqual([x.name, x.doseNo, x.nextDue, x.recordedId], ["พิษสุนัขบ้า", 2, "2026-12-20", null], "ชื่อจากตั้งค่า · เข็ม 2 (16/12 ได้ไปแล้ว) · นัดเข็มถัดไปจากระบบนัด");
  // บันทึกจาก visit (เจ้าหน้าที่แก้เข็มที่ได้)
  await S.saveStaffVaccine(STAFF, "5077", { vn: "V1", icode: "VX", name: "พิษสุนัขบ้า", doseNo: 1, givenOn: "2026-12-17", nextDue: "2026-12-20" });
  assert.equal(state.tables.hb_vaccines.length, 1);
  assert.equal(state.tables.hb_vaccines[0].vn, "V1");
  await assert.rejects(S.saveStaffVaccine(STAFF, "5077", { vn: "V1", icode: "VX", name: "x", doseNo: 1, givenOn: "2026-12-17" }), (e) => e.status === 409);
  await assert.rejects(S.saveStaffVaccine(STAFF, "5077", { vn: "V2", icode: "P1", name: "x", doseNo: 1, givenOn: "2026-12-17" }), (e) => e.status === 404);
  r = await S.listBook({ tab: "vaccine" }, NOW);
  assert.deepEqual(r.rows.find((x) => x.vn === "V1").review, { status: "recorded", count: 1 });
  assert.equal(r.summary.waitVax, 1);
  // เข็มถัดไปของชื่อเดียวกัน = เข็ม 2 สำหรับ visit หลังจากนี้
  // ไม่ต้องบันทึก + แก้
  await S.markNoVaccines(STAFF, "5077", "V3");
  r = await S.listBook({ tab: "vaccine" }, NOW);
  assert.equal(r.rows.find((x) => x.vn === "V3").review.status, "none");
  await S.reopenVaccines("5077", "V3");
  r = await S.listBook({ tab: "vaccine" }, NOW);
  assert.equal(r.rows.find((x) => x.vn === "V3").review, null);
  // ลบเข็มที่มาจาก visit = กลับไปรอบันทึก
  await S.saveStaffVaccine(STAFF, "5077", { id: state.tables.hb_vaccines[0].id, remove: true, name: "x", givenOn: "2026-12-17", doseNo: 1 });
  r = await S.listBook({ tab: "vaccine" }, NOW);
  assert.equal(r.rows.find((x) => x.vn === "V1").review, null);
  // ไม่มีรหัสในตั้งค่า: รู้จากชื่อ
  state.tables.settings[0].value = [];
  r = await S.listBook({ tab: "vaccine" }, NOW);
  assert.deepEqual(r.rows.map((x) => x.vn), ["V1", "V3"]);
});

test("คนที่ใช้สมุด: บัญชี LINE ที่เปิดสมุด · สมุดของใคร (HN ที่ผูก + คนที่เพิ่มเอง) · ใช้ล่าสุดก่อน", async () => {
  state.tables.hb_prefs.push({ line_user_id: "U1", updated_at: "2026-12-10T00:00:00Z" }, { line_user_id: "U9", updated_at: "2026-12-15T00:00:00Z" });
  state.tables.hb_people.push({ id: "p1", line_user_id: "U1", name: "แม่", relation: "parent", created_at: "2026-12-01T00:00:00Z" });
  const r = await S.listBook({ tab: "users" }, NOW);
  assert.deepEqual(r.rows.map((x) => x.uid), ["U9", "U1"]);
  const u1 = r.rows.find((x) => x.uid === "U1");
  assert.equal(u1.name, "Somjai");
  assert.deepEqual(u1.books.map((b) => b.label).sort(), ["ตัวเอง: สมใจ รักดี", "พ่อแม่: แม่"].sort());
  assert.equal(r.summary.users, 2);
});

test("รอบันทึก: เลือกวันได้ (เฉพาะวันนั้น) · ไม่เลือก = 30 วัน", async () => {
  const r = await S.listBook({ tab: "vaccine", date: "2026-12-16" }, NOW);
  assert.deepEqual(r.rows.map((x) => x.vn), ["V3"]);
  assert.equal(r.date, "2026-12-16");
  assert.equal(r.summary.waitVax, 2, "การ์ดยังนับ 30 วัน");
});

test("visit มีหลายวัคซีน: บันทึกตัวแรกแล้วตัวที่เหลือยังบันทึกได้ · ปิดงานเมื่อครบทุกตัว · ไม่ต้องบันทึกที่เหลือได้", async () => {
  state.tables.his_visit_drug_cache.push({ vn: "V1", icode: "TT", drug_name: "TETANUS TOXOID 0.5 ML", qty: 1, unit: "amp", usage_text: null });
  const row = async () => (await S.listBook({ tab: "vaccine" }, NOW)).rows.find((x) => x.vn === "V1").review;
  const visit = async () => (await S.patientBook("5077", NOW)).visits.find((v) => v.vn === "V1");
  const rec = (icode, name) => S.saveStaffVaccine(STAFF, "5077", { vn: "V1", icode, name, doseNo: 1, givenOn: "2026-12-17" });
  await rec("VX", "พิษสุนัขบ้า");
  assert.equal(await row(), null, "เหลืออีกตัว = ยังรอบันทึก");
  let v = await visit();
  assert.equal(v.vaxReview, null);
  assert.deepEqual(v.vax.map((x) => [x.icode, !!x.recordedId]).sort(), [["TT", false], ["VX", true]]);
  await S.markNoVaccines(STAFF, "5077", "V1");
  assert.equal(R.vaxReviewLabel(await row()), "บันทึกแล้ว 1 เข็ม", "ไม่บันทึกที่เหลือ = ปิดงาน เข็มแรกยังอยู่");
  await S.reopenVaccines("5077", "V1");
  assert.equal(await row(), null);
  await rec("TT", "บาดทะยัก");
  assert.deepEqual(await row(), { status: "recorded", count: 2 });
  v = await visit();
  assert.deepEqual(v.vaxReview, { status: "recorded", count: 2 });
});

test("visit มีหลายวัคซีน: นัดชุดปิดให้เฉพาะวัคซีนกลุ่มเดียวกัน", () => {
  const lines = [{ icode: "A", name: "PCEC RABIES VACCINE(IM) 1ML 1 ML" }, { icode: "B", name: "TETANUS TOXOID 0.5 ML" }];
  const given = R.vaxGivenOn([{ name: "พิษสุนัขบ้า", givenOn: "2026-12-27" }]).get("2026-12-27");
  const a = R.vaxVisitState(lines, null, new Set(), given);
  assert.deepEqual([a.review, [...a.inAppt]], [null, ["A"]]);
  assert.deepEqual(R.vaxVisitState(lines, null, new Set(["B"]), given).review, { status: "recorded", count: 1 });
});

test("วัคซีนเชื่อมกับนัดชุดวัคซีน: เข็มที่ฉีดแล้ว + นัดเข็มถัดไปขึ้นในสมุดเอง · งานรอบันทึกปิดเองเมื่อมีในนัด", async () => {
  state.tables.appointment_series = [{ id: "s1", hn: "000005077", title: "วัคซีนพิษสุนัขบ้า IPC" }];
  state.tables.appointment_series_templates = [{ name: "วัคซีนพิษสุนัขบ้า IPC", vaccine: "พิษสุนัขบ้า", code: "IPC" }];
  state.tables.appointments.push(
    { id: "d1", hn: "000005077", series_id: "s1", series_seq: 1, series_label: "เข็ม 1", appoint_date: "2026-12-16", status: "attended", series_done: true, purpose_text: "วัคซีน" },
    { id: "d2", hn: "000005077", series_id: "s1", series_seq: 2, series_label: "เข็ม 2", appoint_date: "2026-12-19", status: "scheduled", series_done: false, purpose_text: "วัคซีน" },
    { id: "d3", hn: "000005077", series_id: "s1", series_seq: 3, series_label: "เข็ม 3", appoint_date: "2026-12-23", status: "scheduled", series_done: false, purpose_text: "วัคซีน" },
  );
  const b = await S.patientBook("5077", NOW);
  assert.deepEqual(b.vaccines.map((v) => [v.name, v.doseNo, v.doseTotal, v.givenOn, v.nextDue, !!v.fromAppt]), [
    ["พิษสุนัขบ้า", 2, null, "2026-12-17", null, true],
    ["พิษสุนัขบ้า", 1, 3, "2026-12-16", "2026-12-19", true],
  ], "เข็มจากนัด + เข็มที่จ่ายใน iService (17/12) · ประวัติครบ");
  assert.equal(b.history.total, 2, "ประวัติการมาทั้งหมดเหมือนแผงแชท");
  assert.equal(b.visits.find((v) => v.vn === "V3").vaxReview.auto, true, "V3 (16/12) มีในนัดแล้ว");
  assert.equal(b.visits.find((v) => v.vn === "V1").vax[0].doseNo, 2, "visit 17/12 เดาเป็นเข็ม 2 จากนัด");
  const r = await S.listBook({ tab: "vaccine" }, NOW);
  assert.equal(R.vaxReviewLabel(r.rows.find((x) => x.vn === "V3").review), "มีในนัดวัคซีนแล้ว");
  assert.equal(r.rows.find((x) => x.vn === "V1").review, null);
  // สมุดคนไข้ (LINE)
  const home = await P.homeData("U1", "hn:000005077", NOW);
  assert.deepEqual(home.vaccine, { name: "พิษสุนัขบ้า", doseNo: 3, due: "2026-12-19" }, "ฉีดแล้ว 2 เข็ม (นัด + iService) เข็มถัดไปคือ 3");
});

test("หน้ายาคนไข้: ยาจาก visit ล่าสุด · รู้วิธีกิน (iService) เปิดเตือนได้เลย · ยาฆ่าเชื้อขึ้น รับประทานจนหมด · ไม่รู้ = ขอเจ้าหน้าที่", async () => {
  state.tables.hb_prefs.push({ line_user_id: "U1", updated_at: "2026-12-10T00:00:00Z" });
  let d = await P.medsData("U1", "hn:000005077", NOW);
  const amox = d.clinic.find((c) => c.icode === "A1"), para = d.clinic.find((c) => c.icode === "P1");
  assert.deepEqual([amox.known, amox.course, amox.note, amox.endDate], [true, true, "รับประทานจนหมด", "2026-12-23"]);
  assert.equal(para.known, false, "ไม่มีวิธีใช้ใน iService");
  assert.ok(!d.clinic.some((c) => c.icode === "VX"), "วัคซีนไม่ขึ้นในหน้ายา");
  // เปิดเตือนเอง
  d = await P.startClinicMed("U1", { subject: "hn:000005077", vn: "V1", icode: "A1" }, NOW);
  const med = state.tables.hb_meds.find((m) => m.icode === "A1");
  assert.deepEqual([med.source, med.remind, med.note, med.end_date, med.times.length], ["clinic", true, "รับประทานจนหมด", "2026-12-23", 3]);
  assert.ok(!d.clinic.some((c) => c.icode === "A1"));
  // ย้ายเวลาเตือน: จำนวนเท่าเดิมเท่านั้น
  await assert.rejects(P.updateMed("U1", { medId: med.id, times: ["09:00"] }), /ครบ 3 เวลา/);
  await P.updateMed("U1", { medId: med.id, times: ["07:00", "13:00", "19:00"] });
  assert.equal(state.tables.hb_meds.find((m) => m.id === med.id).patient_times, true);
  // ขอให้เจ้าหน้าที่ใส่วิธีกิน PARACETAMOL → งานในรอบันทึกยา → เจ้าหน้าที่บันทึกแล้วเปิดเตือนให้
  d = await P.requestMed("U1", { subject: "hn:000005077", kind: "setup", vn: "V1", icode: "P1" }, NOW);
  assert.equal(d.clinic.find((c) => c.icode === "P1").requested, true);
  await S.markNoMeds(STAFF, "5077", "V1");
  let w = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(w.rows.find((x) => x.vn === "V1").asked, 1);
  assert.equal(w.summary.waitMeds, 2, "ปิดงาน visit แล้วแต่ยังมีคำขอ = ยังเป็นงาน (+ V2)");
  const b = await S.patientBook("5077", NOW);
  await S.recordVisitMed(STAFF, "5077", { vn: "V1", icode: "P1", dose: "1 เม็ด", meal: "after", times: ["08:00"], days: 3, last: true });
  assert.equal(state.tables.hb_med_requests[0].status, "done");
  assert.equal(state.tables.hb_meds.find((m) => m.icode === "P1").remind, true, "คนไข้ขอไว้ = เปิดเตือนให้");
  w = await S.listBook({ tab: "wait" }, NOW);
  assert.equal(w.rows[0].asked, 0);
  // ขอแก้วิธีกิน (ยาฆ่าเชื้อก็ขอได้จากเจ้าหน้าที่ แต่หน้าคนไข้ซ่อนปุ่ม) → เจ้าหน้าที่ปิดคำขอ
  await P.requestMed("U1", { kind: "change", medId: med.id, note: "แพทย์ให้กินวันละ 2 ครั้ง" }, NOW);
  const bk = await S.patientBook("5077", NOW);
  const ask = bk.meds.find((m) => m.id === med.id).asks[0];
  assert.equal(ask.note, "แพทย์ให้กินวันละ 2 ครั้ง");
  await S.closeAsk(STAFF, "5077", ask.id);
  assert.equal(state.tables.hb_med_requests.find((r) => r.id === ask.id).status, "dismissed");
});

test("ชื่อวัคซีน: ชุดนัดชื่อกว้าง ๆ ใช้ยาที่จ่ายจริง · คนไข้เห็นชื่อไทย เจ้าหน้าที่เห็นชื่อยาเต็ม", async () => {
  state.tables.appointment_series = [{ id: "s2", hn: "000005077", title: "ฉีดยา-วัคซีน" }];
  state.tables.appointment_series_templates = [];
  state.tables.appointments.push({ id: "e1", hn: "000005077", series_id: "s2", series_seq: 1, series_label: "เข็ม 1", appoint_date: "2026-12-16", status: "attended", series_done: true, purpose_text: "ฉีดยา-วัคซีน" });
  const b = await S.patientBook("5077", NOW);
  const d1 = b.vaccines.find((v) => v.givenOn === "2026-12-16");
  assert.deepEqual([d1.name, d1.fullName], ["พิษสุนัขบ้า", "RABIES VACCINE"]);
  const v = await P.vaccinesData("U1", "hn:000005077", NOW);
  assert.ok(v.groups.every((g) => g.name === "พิษสุนัขบ้า"), "คนไข้เห็นชื่อไทยกลุ่มเดียว");
});

test("ภาษาสมุด = ภาษาที่ตั้งในแชท · เปลี่ยนในสมุดแล้วแชทเปลี่ยนตาม (ข้อความนัดใช้ภาษาเดียวกัน)", async () => {
  const ct = state.tables.contacts.find((c) => c.id === "ct1");
  ct.language = "th";
  assert.equal((await P.updatePrefs("U1", {})).lang, "th");
  ct.language = "zh";
  assert.equal((await P.updatePrefs("U1", {})).lang, "en", "ภาษาอื่น = อังกฤษ");
  assert.equal((await P.updatePrefs("U1", { lang: "en" })).lang, "en");
  assert.equal(ct.language, "zh", "เลือกอังกฤษซ้ำ ไม่ทับภาษาเดิมของแชท");
  assert.equal((await P.updatePrefs("U1", { lang: "th" })).lang, "th");
  assert.deepEqual([ct.language, ct.language_locked], ["th", true]);
});

test("ไม่ต้องบันทึก: ยาหมดแล้ว (คำนวณจากวิธีใช้ที่จำไว้) · เก่าเกิน (ยาคำนวณไม่ได้) · ยังไม่หมด = ต้องบันทึก", () => {
  const amox = { icode: "A1", qty: 21, unit: "CAP" }, para = { icode: "P1", qty: 10, unit: "TAB" };
  const presets = { A1: { dose: "1 เม็ด", times: ["08:00", "12:00", "18:00"], prn: false, altDay: false } };
  assert.equal(R.visitSkip("2026-12-01", [amox], presets, "2026-12-17", 15), "finished", "7 วัน หมด 08/12");
  assert.equal(R.visitSkip("2026-12-12", [amox], presets, "2026-12-17", 15), null, "ยังกินอยู่ถึง 19/12");
  assert.equal(R.visitSkip("2026-12-10", [amox, para], presets, "2026-12-17", 15), null, "พาราไม่มีวิธีใช้ และ visit ยังไม่เก่าเกิน 15 วัน");
  assert.equal(R.visitSkip("2026-12-01", [amox, para], presets, "2026-12-17", 15), "stale", "เก่ากว่า 15 วัน");
  assert.equal(R.visitSkip("2026-12-02", [para], {}, "2026-12-17", 15), null, "ครบ 15 วันพอดี ยังไม่เก่าเกิน");
  const long = { icode: "M1", qty: 90, unit: "TAB" };
  assert.equal(R.visitSkip("2026-11-01", [long], { M1: { dose: "1 เม็ด", times: ["08:00"], prn: false, altDay: false } }, "2026-12-17", 15), null, "ยา 90 วันยังไม่หมด แม้ visit เก่ากว่า 15 วัน");
  assert.equal(R.normalizeStaleDays("abc"), 15);
  assert.equal(R.skipLabel("stale", 15), "ไม่ต้องบันทึก · เก่าเกิน 15 วัน");
});

test("หน้าสมุด: visit ที่ยาหมดแล้วไม่เปิดให้บันทึกและไม่นับเป็นรอ · คนไข้ขอวิธีกิน = ยังต้องบันทึก · ตั้งจำนวนวันได้", async () => {
  state.tables.his_visit_cache.push({ vn: "V0", hn: "000005077", patient_name: "สมใจ รักดี", visit_date: "2026-11-20", visit_time: "09:00", doctor_name: "นพ.วิทยา" });
  state.tables.his_visit_drug_cache.push({ vn: "V0", icode: "A1", drug_name: "Amoxicillin 500 mg", qty: 21, unit: "CAP", usage_text: null, visit_date: "2026-11-20" });
  state.tables.hb_drug_presets.push({ icode: "A1", name: "AMOXICILLIN 500 MG", plan: { dose: "1 เม็ด", method: "รับประทาน", meal: "after", times: ["08:00", "12:00", "18:00"], prn: false, altDay: false, note: "" } });
  let b = await S.patientBook("5077", NOW);
  const v0 = b.visits.find((v) => v.vn === "V0"), v1 = b.visits.find((v) => v.vn === "V1");
  assert.equal(v0.skip, "finished");
  assert.equal(v0.pending, false);
  assert.equal(v1.skip, null, "visit วันนี้ยังต้องบันทึก");
  assert.equal(b.staleDays, 15);
  state.tables.hb_med_requests.push({ id: "q1", subject: "hn:000005077", vn: "V0", icode: "A1", med_id: null, kind: "setup", note: null, status: "open", created_at: "2026-12-17T01:00:00Z" });
  b = await S.patientBook("5077", NOW);
  assert.equal(b.visits.find((v) => v.vn === "V0").skip, null, "คนไข้ขอ = ต้องบันทึก");
  await S.saveHbSettings({ staleDays: 30 });
  assert.equal((await S.hbSettings()).staleDays, 30);
  await assert.rejects(S.saveHbSettings({ staleDays: 0 }), /1–365/);
});

test("ยาฉีดคุมกำเนิด: ขึ้นในสมุดวัคซีนด้วยชื่อที่ถูก · DEPO-MEDROL ไม่ใช่ยาคุม", async () => {
  assert.equal(R.isVaccineLine("1003836", "Depo monat 25mg/5mg", []), true);
  assert.equal(R.isVaccineLine("X1", "DEPO-MEDROL 40 MG", []), false);
  assert.equal(R.isVaccineLine("X2", "DEPO-TESTOSTERONE 250 MG", []), false);
  assert.equal(R.vaccineNameFor("1003836", "Depo monat 25mg/5mg", []), "ยาฉีดคุมกำเนิด 1 เดือน");
  assert.equal(R.vaccineNameFor("X3", "DMPA 150 MG/ML", []), "ยาฉีดคุมกำเนิด 3 เดือน");
  assert.equal(R.contraceptiveLabel("ฉีดยาคุมกำเนิด 3 เดือน"), "ยาฉีดคุมกำเนิด 3 เดือน");
  assert.equal(R.contraceptiveLabel("ฉีดยาคุมกำเนิด 1 เดือน"), "ยาฉีดคุมกำเนิด 1 เดือน");
  assert.equal(R.vaccineNameFor("V9", "INFLUENZA VACCINE", []), "INFLUENZA VACCINE", "วัคซีนจริงเหมือนเดิม");
  const VS = await import("../src/lib/vaccine-series.ts");
  assert.equal(VS.vaccineGroupOf("Depo monat 25mg/5mg", "วัคซีน"), "ยาฉีดคุมกำเนิด 1 เดือน", "ชุดนัดชื่อกว้าง ๆ (ฉีดยา-วัคซีน) แต่ยาวันนั้นเป็นยาคุม");
  assert.equal(VS.vaccineGroupOf("INFLUENZA VACCINE", "วัคซีน"), "ไข้หวัดใหญ่");
  // ยาคุมใน visit ไม่ขึ้นในรอบันทึกยา แต่ไปอยู่รอบันทึกวัคซีน
  state.tables.his_visit_drug_cache.push({ vn: "V1", icode: "1003836", drug_name: "Depo monat 25mg/5mg", qty: 1, unit: "VIAL", usage_text: null, visit_date: "2026-12-17" });
  const w = await S.listBook({ tab: "wait" }, NOW);
  assert.ok(!w.rows.find((x) => x.vn === "V1").drugs.some((d) => /DEPO/.test(d)));
  const v = await S.listBook({ tab: "vaccine" }, NOW);
  assert.ok(v.rows.find((x) => x.vn === "V1").vaccines.some((d) => /DEPO/i.test(d)));
});

test("นับเข็มวัคซีนจากประวัติ: จ่ายยาใน iService ที่ยังไม่บันทึกก็นับ · ชื่อต่างกันแต่วัคซีนเดียวกัน · วันเดียวกันนับครั้งเดียว · เคยฉีดที่อื่น", async () => {
  // V3 (16/12) ยังไม่ได้บันทึก · V1 (17/12) ต้องเป็นเข็ม 2
  let b = await S.patientBook("5077", NOW);
  assert.equal(b.visits.find((v) => v.vn === "V3").vax[0].doseNo, 1);
  assert.equal(b.visits.find((v) => v.vn === "V1").vax[0].doseNo, 2);
  // บันทึก V3 แล้ว (มีทั้งในสมุดและประวัติจ่ายยา) ไม่นับซ้ำ
  await S.saveStaffVaccine(STAFF, "5077", { vn: "V3", icode: "VX", name: "RABIES VACCINE", doseNo: 1, givenOn: "2026-12-16" });
  b = await S.patientBook("5077", NOW);
  assert.equal(b.visits.find((v) => v.vn === "V1").vax[0].doseNo, 2);
  // คนไข้เคยฉีดที่อื่น 2 เข็ม (บันทึกเข็ม 2 ไว้)
  state.tables.hb_vaccines.push({ id: "own", subject: "hn:000005077", name: "วัคซีนพิษสุนัขบ้า", dose_no: 2, dose_total: null, given_on: "2026-11-01", next_due: null, place: "รพ.อื่น", source: "self", vn: null, icode: null });
  b = await S.patientBook("5077", NOW);
  assert.equal(b.visits.find((v) => v.vn === "V1").vax[0].doseNo, 4, "ที่อื่น 2 + คลินิก 16/12");
  assert.equal(R.nextDoseNo(b.vaxHistory, "ไข้หวัดใหญ่", "2026-12-17"), 1, "วัคซีนอื่นไม่ปนกัน");
  assert.equal(R.nextDoseNo([], "", "2026-12-17"), 1);
});

test("ข้อมูลล่าสุดของรายการ (snapshot): เห็นทันทีเมื่อกลับมา · เก่ากว่า 10 นาทีไม่ใช้ · ล้างได้ · ไม่โตไม่จบ", async () => {
  const N = await import("../src/lib/snapshot.ts");
  N.saveSnapshot("a", { rows: [1] }, 0);
  assert.deepEqual(N.snapshotOf("a", 1000), { rows: [1] });
  assert.equal(N.snapshotOf("a", 11 * 60_000), null);
  for (let i = 0; i < 50; i++) N.saveSnapshot(`k${i}`, i, 0);
  assert.equal(N.snapshotOf("a", 1), null, "เกิน 40 รายการ ตัวเก่าสุดหลุด");
  N.clearSnapshots();
  assert.equal(N.snapshotOf("k49", 1), null);
});

test("TETANUS TOXOID เป็นวัคซีน · ยาทั่วไปไม่ใช่ · รอบันทึก→รอพิมพ์→พิมพ์แล้ว ในวันเดียวกัน", async () => {
  for (const n of ["TETANUS TOXOID 0.5 ML", "VERORAB", "PCEC RABIES VACCINE(IM) 1ML", "DMPA 150 MG"]) assert.ok(R.isVaccineLine("x", n, []), n);
  for (const n of ["PARACETAMOL 500 MG", "VITAMIN B COMPLEX", "FLUCONAZOLE 200 MG", "DEPO-MEDROL"]) assert.ok(!R.isVaccineLine("x", n, []), n);
  // วันเดียวกัน: V1 พิมพ์แล้ว ต้องอยู่หลัง V2 ที่รอบันทึก แม้มาทีหลัง
  state.tables.hb_visit_reviews.push({ vn: "V2", status: "recorded", med_count: 1 });
  state.tables.hb_label_prints = [{ id: 1, vn: "V2" }];
  let r = await S.listBook({ tab: "wait" }, NOW);
  assert.deepEqual(r.rows.map((x) => x.vn), ["V1", "V2"]);
  state.tables.hb_label_prints = [];
  r = await S.listBook({ tab: "wait" }, NOW);
  assert.deepEqual(r.rows.map((x) => x.vn), ["V1", "V2"]);
});
