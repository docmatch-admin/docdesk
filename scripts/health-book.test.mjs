// สมุดสุขภาพ (LIFF /health): เกณฑ์ความดัน/น้ำตาล มื้อยา สิทธิ์ดูข้อมูลตามบัญชี LINE · npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const R = await import("../src/lib/health-book-rules.ts");
const S = await import("../src/lib/health-book-store.ts");

const NOW = Date.parse("2026-12-17T05:30:00Z"); // 12:30 เวลาไทย

beforeEach(() => {
  resetDb({
    channels: [{ id: "line", type: "line" }, { id: "fb", type: "facebook" }],
    contacts: [{ id: "ct1", channel_id: "line", external_id: "U1" }, { id: "ct2", channel_id: "line", external_id: "U2" }],
    conversations: [{ id: "conv1", contact_id: "ct1", channel_id: "line" }, { id: "conv2", contact_id: "ct2", channel_id: "line" }],
    patient_links: [
      { conversation_id: "conv1", hn: "000005077", role: "patient", patient_name: "สมใจ รักดี", linked_at: "2026-11-01T00:00:00Z" },
      { conversation_id: "conv1", hn: "5210", role: "relative", patient_name: "ด.ช.ภูมิ รักดี", linked_at: "2026-11-02T00:00:00Z" },
      { conversation_id: "conv2", hn: "000009999", role: "patient", patient_name: "คนอื่น", linked_at: "2026-11-01T00:00:00Z" },
    ],
    hb_people: [], hb_meds: [], hb_med_logs: [], hb_vitals: [], hb_vaccines: [], hb_prefs: [], settings: [],
    his_patient_cache: [], his_visit_cache: [], his_visit_drug_cache: [], lab_results: [], appointments: [],
  });
});

test("ความดัน: บ้าน <135/85 ปกติ · 135–179 สูง · ≥180/110 สูงมาก · คลินิกใช้ 140/90", () => {
  assert.equal(R.bpLevel(128, 82), "ok");
  assert.equal(R.bpLevel(135, 80), "high");
  assert.equal(R.bpLevel(120, 85), "high");
  assert.equal(R.bpLevel(180, 90), "veryHigh");
  assert.equal(R.bpLevel(150, 110), "veryHigh");
  assert.equal(R.bpLevel(138, 86, "clinic"), "ok");
  assert.equal(R.bpLevel(140, 80, "clinic"), "high");
  assert.equal(R.levelLabel("bp", "ok"), "ปกติ");
});

test("น้ำตาล: ต่ำ <70 · ก่อนอาหาร ≤130 · หลังอาหาร ≤180 · ≥250 สูงมาก", () => {
  assert.equal(R.sugarLevel(65, "before"), "low");
  assert.equal(R.sugarLevel(130, "before"), "ok");
  assert.equal(R.sugarLevel(131, "before"), "high");
  assert.equal(R.sugarLevel(165, "after"), "ok");
  assert.equal(R.sugarLevel(181, "after"), "high");
  assert.equal(R.sugarLevel(250, "after"), "veryHigh");
  assert.equal(R.levelLabel("sugar", "ok"), "ในเกณฑ์");
});

test("เกณฑ์จากตั้งค่า: ค่าที่ขาด/ผิดใช้ค่าเริ่มต้น", () => {
  const t = R.mergeThresholds({ bpHome: { highSys: 130, highDia: "x" }, sugar: { beforeMax: 120 } });
  assert.equal(t.bpHome.highSys, 130);
  assert.equal(t.bpHome.highDia, 85);
  assert.equal(t.sugar.beforeMax, 120);
  assert.equal(R.bpLevel(132, 80, "self", t), "high");
});

test("ชื่อยาเป็นตัวพิมพ์ใหญ่เสมอ", () => {
  assert.equal(R.normalizeDrugName("  metformin   500 mg "), "METFORMIN 500 MG");
});

test("มื้อยา: ครบแล้ว = done · มื้อแรกที่ถึงเวลาแต่ยังไม่ครบ = now · ยาหมดช่วงไม่นับ", () => {
  const meds = [
    { id: "m1", name: "METFORMIN 500 MG", dose: "1 เม็ด", times: ["08:00", "12:00", "18:00"], meal: "after", start_date: "2026-12-01", end_date: null, active: true },
    { id: "m2", name: "AMLODIPINE 5 MG", dose: "1 เม็ด", times: ["12:00"], meal: "after", start_date: "2026-12-01", end_date: null, active: true },
    { id: "m3", name: "OLD", dose: null, times: ["08:00"], meal: null, start_date: "2026-11-01", end_date: "2026-11-30", active: true },
  ];
  const logs = [{ med_id: "m1", slot: "08:00", taken_at: "2026-12-17T01:06:00Z" }, { med_id: "m1", slot: "12:00", taken_at: "2026-12-17T05:10:00Z" }];
  const s = R.daySlots(meds, logs, "2026-12-17", "12:30");
  assert.deepEqual(s.map((x) => [x.time, x.state]), [["08:00", "done"], ["12:00", "now"], ["18:00", "next"]]);
  assert.equal(s[0].items.length, 1);
  assert.equal(s[0].label, "ยาเช้า");
  assert.equal(s[1].meal, "after");
  assert.deepEqual(s[1].items.map((i) => [i.name, i.taken]), [["AMLODIPINE 5 MG", false], ["METFORMIN 500 MG", true]]);
  // ยังไม่ถึงเวลามื้อไหน → มื้อถัดไปเป็น now
  assert.equal(R.daySlots(meds, [], "2026-12-17", "06:00")[0].state, "now");
});

test("subject: hn 9 หลัก หรือ p:uuid เท่านั้น", () => {
  assert.deepEqual(R.parseSubject("hn:000005077"), { kind: "hn", hn: "000005077" });
  assert.equal(R.parseSubject("hn:5077"), null);
  assert.equal(R.parseSubject("x"), null);
});

test("การ์ดหน้าแรก: ตัดค่าแปลก เติมการ์ดที่ขาด", () => {
  assert.deepEqual(R.normalizeHomeCards([{ id: "sugar", on: false }, { id: "zzz" }, { id: "sugar" }]).map((c) => `${c.id}:${c.on}`), ["meds:true", "lab:true", "appt:true", "bp:true", "sugar:false", "vaccine:true", "labtrend:true"]);
  // ค่าเดิม 4 การ์ด (ก่อนมีผลแล็บ/นัด): การ์ดใหม่แทรกหลังยา
  assert.deepEqual(R.normalizeHomeCards([{ id: "bp" }, { id: "meds" }, { id: "sugar" }, { id: "vaccine", on: false }]).map((c) => c.id), ["bp", "meds", "lab", "appt", "sugar", "vaccine", "labtrend"]);
});

test("คนในสมุด: HN ที่ผูกกับแชท LINE ของบัญชีนี้เท่านั้น คนไข้เองก่อนญาติ + คนที่เพิ่มเอง", async () => {
  state.tables.hb_people.push({ id: "11111111-1111-1111-1111-111111111111", line_user_id: "U1", name: "ด.ญ.ใบเตย รักดี", relation: "child", created_at: "2026-12-01" });
  const p = await S.peopleOf("U1");
  assert.deepEqual(p.map((x) => [x.subject, x.sub]), [
    ["hn:000005077", "ฉัน HN 5077"],
    ["hn:000005210", "ครอบครัว HN 5210"],
    ["p:11111111-1111-1111-1111-111111111111", "ลูก บันทึกเอง"],
  ]);
  assert.equal(p[2].initial, "บ");
});

test("ดูข้อมูลคนที่ไม่ได้อยู่ในบัญชีไม่ได้", async () => {
  await assert.rejects(S.vitalsData("U1", "hn:000009999", "bp", NOW), (e) => e.status === 404);
  await assert.rejects(S.addVital("U2", { subject: "hn:000005077", kind: "bp", sys: 120, dia: 80 }, NOW), (e) => e.status === 404);
});

test("บันทึกความดัน: ตรวจค่า แล้วได้สถานะตามเกณฑ์", async () => {
  await assert.rejects(S.addVital("U1", { subject: "hn:000005077", kind: "bp", sys: 80, dia: 90 }, NOW), /ตัวล่างต้องน้อยกว่าตัวบน/);
  const r = await S.addVital("U1", { subject: "hn:000005077", kind: "bp", sys: 141, dia: 90, pulse: 80 }, NOW);
  assert.equal(r.recent[0].label, "สูง");
  assert.equal(state.tables.hb_vitals[0].source, "self");
});

test("เพิ่มยา: ชื่อตัวใหญ่ เตือนปิดเป็นค่าเริ่มต้น · กดเมื่อกินแล้วมื้อนั้นครบ", async () => {
  const { id } = await S.addMed("U1", { subject: "hn:000005077", name: "amlodipine 5 mg", dose: "1 เม็ด", times: ["12:00"], meal: "after", startDate: "2026-12-01" });
  const m = state.tables.hb_meds.find((x) => x.id === id);
  assert.equal(m.name, "AMLODIPINE 5 MG");
  assert.equal(m.remind, false);
  const r = await S.markDose("U1", { medId: id, slot: "12:00" }, NOW);
  assert.equal(r.slots[0].state, "done");
  await assert.rejects(S.markDose("U2", { medId: id, slot: "12:00" }, NOW), (e) => e.status === 404);
});

test("ยาที่คลินิกสั่ง: คนไข้เปิด/ปิดเตือนได้ แต่แก้ข้อมูลยาไม่ได้", async () => {
  state.tables.hb_meds.push({ id: "22222222-2222-2222-2222-222222222222", subject: "hn:000005077", name: "METFORMIN 500 MG", dose: "1 เม็ด", times: ["08:00"], meal: "after", start_date: "2026-12-01", end_date: null, source: "clinic", remind: false, active: true, created_at: "2026-12-01" });
  await S.updateMed("U1", { medId: "22222222-2222-2222-2222-222222222222", remind: true });
  assert.equal(state.tables.hb_meds[0].remind, true);
  await assert.rejects(S.updateMed("U1", { medId: "22222222-2222-2222-2222-222222222222", fields: { name: "X", times: ["08:00"] } }), (e) => e.status === 403);
});

test("ประวัติ: ผลแล็บทุกรายการที่มีไฟล์ (รวมผลก่อนผูก LINE ที่ไม่ได้ส่ง) · ยังไม่มีไฟล์ = ไม่ขึ้น", async () => {
  state.tables.lab_results.push(
    { id: "33333333-3333-3333-3333-333333333333", patient_id: "000005077", order_datetime: "2026-12-15T09:00:00", notified_at: "2026-12-16T10:00:00Z", pdf_path: "a.pdf", created_at: "2026-12-15T10:00:00Z" },
    { id: "55555555-5555-5555-5555-555555555555", patient_id: "000005077", order_datetime: "2026-11-02T09:00:00", notified_at: null, notify_status: "unreachable", pdf_path: "b.pdf", created_at: "2026-11-02T10:00:00Z" },
    { id: "44444444-4444-4444-4444-444444444444", patient_id: "000005077", order_datetime: "2026-12-16T09:00:00", notified_at: null, pdf_path: null, created_at: "2026-12-16T10:00:00Z" },
  );
  state.tables.his_visit_cache.push({ vn: "691215094200", hn: "000005077", visit_date: "2026-12-15", doctor_name: "นพ.วิทยา", diagnosis: null });
  const h = await S.historyData("U1", "hn:000005077", "all", undefined, NOW);
  assert.deepEqual(new Set(h.items.map((i) => i.kind)), new Set(["visit", "lab"]));
  assert.equal(h.items.filter((i) => i.kind === "lab").length, 2);
  const unread = await S.labData("U1", "hn:000005077", "55555555-5555-5555-5555-555555555555");
  assert.equal(unread.resultDate, "2026-11-02");
  assert.equal(unread.reading, true, "ยังไม่อ่านค่า: อ่านตอนเปิดดู ยังไม่แสดงค่า");
  assert.deepEqual(unread.values, []);
  Object.assign(state.tables.lab_results.find((r) => r.id === "55555555-5555-5555-5555-555555555555"), { values_status: "done", values_version: 1, version_number: 1 });
  assert.equal((await S.labData("U1", "hn:000005077", "55555555-5555-5555-5555-555555555555")).reading, undefined, "อ่านแล้วแสดงผลปกติ");
  await assert.rejects(S.labData("U1", "hn:000005077", "44444444-4444-4444-4444-444444444444"), (e) => e.status === 404);
  // การ์ด LINE (?lab=): ผลนี้เป็นของใครในบัญชีนี้ · ไม่มี PDF / ไม่ใช่ของบัญชีนี้ = 404
  assert.deepEqual(await S.labOwner("U1", "33333333-3333-3333-3333-333333333333"), { subject: "hn:000005077" });
  await assert.rejects(S.labOwner("U1", "44444444-4444-4444-4444-444444444444"), (e) => e.status === 404);
  await assert.rejects(S.labOwner("U2", "33333333-3333-3333-3333-333333333333"), (e) => e.status === 404);
  await assert.rejects(S.labOwner("U1", "not-an-id"), (e) => e.status === 404);
  // เปิดดูในสมุด = นับว่าเปิดผลแล็บแล้ว + จำว่าเปิดในสมุด · ถามซ้ำระหว่างอ่านค่าไม่นับ
  const lab = () => state.tables.lab_results.find((r) => r.id === "55555555-5555-5555-5555-555555555555");
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(lab().first_viewed_at && lab().viewed_in_book_at, "เปิดในสมุดแล้ว");
  const count = lab().view_count;
  await S.labData("U1", "hn:000005077", "55555555-5555-5555-5555-555555555555", true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(lab().view_count, count, "poll ไม่นับซ้ำ");
});

test("เปิดสมุด (แม้ไม่ได้บันทึกอะไร) = ใช้สมุด", async () => {
  state.tables.hb_opens = [];
  await S.homeData("U1", "hn:000005077", NOW);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(state.tables.hb_opens.map((o) => [o.line_user_id, o.subject]), [["U1", "hn:000005077"]]);
});

test("เริ่มใช้ครั้งแรก: บัญชีที่ยังไม่ผูก HN สร้างตัวเองเป็นคนแรก", async () => {
  const r = await S.startBook("U9", "Somjai");
  assert.match(r.subject, /^p:/);
  const p = await S.peopleOf("U9");
  assert.equal(p[0].sub, "ฉัน บันทึกเอง");
});

test("นัดหมาย: เห็นนัดของ HN ที่ผูก · ยืนยันได้ · บัญชีอื่นกดไม่ได้ · ขอให้โทรได้", async () => {
  state.tables.appointments = [
    { id: "a1", hn: "000005077", patient_name: "สมใจ รักดี", conversation_id: "conv1", appoint_date: "2026-12-26", time_mode: "slot", time_start: "09:00:00", time_end: "10:00:00", purpose_text: "ฟังผลเลือด", series_label: null, instructions: "งดอาหาร", status: "scheduled", reschedule_request: null },
    { id: "a2", hn: "000009999", patient_name: "คนอื่น", conversation_id: "conv2", appoint_date: "2026-12-26", time_mode: "exact", time_start: "10:00:00", time_end: null, purpose_text: null, series_label: null, instructions: null, status: "scheduled", reschedule_request: null },
    { id: "a3", hn: "000005077", patient_name: "สมใจ รักดี", conversation_id: "conv1", appoint_date: "2026-12-01", time_mode: "exact", time_start: "10:00:00", time_end: null, purpose_text: null, series_label: null, instructions: null, status: "scheduled", reschedule_request: null },
  ];
  state.tables.appointment_recipients = [];
  state.tables.appointment_events = [];
  state.tables.chat_tasks = [];
  state.tables.messages = [];
  const d = await S.appointmentsData("U1", NOW);
  assert.deepEqual(d.appointments.map((a) => [a.id, a.time, a.purpose]), [["a1", "09:00–10:00", "ฟังผลเลือด"]]);
  await assert.rejects(S.confirmAppointment("U1", "a2", NOW), (e) => e.status === 404);
  const r = await S.confirmAppointment("U1", "a1", NOW);
  assert.equal(r.appointments[0].status, "confirmed");
  await S.requestReschedule("U1", { id: "a1", call: true }, NOW);
  assert.equal(state.tables.appointments[0].status, "reschedule_requested");
  assert.equal(state.tables.chat_tasks.length, 1);
});

test("ความดัน 4 ระดับ: ต่ำเมื่อตัวบน < 90 หรือตัวล่าง < 60 · สีตามระดับ", () => {
  assert.equal(R.bpLevel(85, 70), "low");
  assert.equal(R.bpLevel(110, 55), "low");
  assert.equal(R.bpLevel(120, 80), "ok");
  assert.equal(R.bpLevel(140, 80), "high");
  assert.equal(R.bpLevel(185, 80), "veryHigh");
  assert.deepEqual(["veryHigh", "high", "abn", "ok", "low"].map(R.levelTone), ["vhi", "hi", "hi", "ok", "lo"]);
});
