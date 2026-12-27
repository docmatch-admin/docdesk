// แก้ยาที่จ่ายหลังบันทึก/พิมพ์ฉลาก: จำนวน เปลี่ยน เพิ่ม เอาออก · EHP แก้ตาม/แก้ต่างทีหลัง · พิมพ์ใหม่เฉพาะตัวที่แก้
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const S = await import("../src/lib/health-book-staff.ts");
const E = await import("../src/lib/visit-med-edit.ts");
const L = await import("../src/lib/drug-label-store.ts");
const R = await import("../src/lib/health-book-staff-rules.ts");

const TODAY = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const HN = "000005077", U = "ครั้งละ 1 เม็ด วันละ 1 ครั้ง หลังอาหาร เช้า";
const drug = (icode, drug_name, qty, vn = "V1") => ({ vn, icode, drug_name, qty, unit: "TAB", usage_text: null, visit_date: TODAY });
const rx = (name, usage) => ({ hn: HN, visit_date: TODAY, visit_time: null, drug_key: `${name} TAB`, drug_name: name, usage_text: usage });
beforeEach(() => resetDb({
  channels: [], contacts: [], conversations: [], patient_links: [], staff: [{ id: "s1", display_name: "พนักงาน A" }],
  his_visit_cache: [{ vn: "V1", hn: HN, patient_name: "สมใจ", visit_date: TODAY, visit_time: "09:00", doctor_name: "นพ." }],
  his_visit_drug_cache: [drug("A", "AMLODIPINE 10 MG", 30), drug("B", "LOSARTAN 50 MG", 30), drug("C", "SIMVASTATIN 20 MG", 30, "OLD"), drug("VX", "RABIES VACCINE", 1, "OLD")],
  his_rx_usage: [rx("AMLODIPINE 10 MG", U), rx("LOSARTAN 50 MG", U)],
  settings: [], hb_people: [], hb_meds: [], hb_med_logs: [], hb_vitals: [], hb_vaccines: [], hb_prefs: [], hb_visit_reviews: [], hb_vaccine_reviews: [], hb_drug_presets: [], hb_med_requests: [], hb_label_prints: [], hb_visit_med_edits: [],
  his_patient_cache: [], patients: [], lab_results: [], appointments: [], user_preferences: [],
}));
const med = (ic) => state.tables.hb_meds.find((m) => m.icode === ic);
const line = (ic) => state.tables.his_visit_drug_cache.find((l) => l.vn === "V1" && l.icode === ic);
const row = async () => (await S.listBook({ tab: "wait" })).rows.find((r) => r.vn === "V1");
const plan = (o = {}) => ({ dose: "1 เม็ด", method: "รับประทาน", meal: "after", times: ["08:00"], prn: false, altDay: false, note: "", days: 30, ...o });
const print = async () => { await L.logLabelPrint("s1", HN, { vn: "V1", ids: state.tables.hb_meds.filter((m) => m.active).map((m) => m.id), qtys: Object.fromEntries(state.tables.hb_meds.map((m) => [m.id, m.qty ?? line(m.icode)?.qty ?? null])) }); };
const save = (items, doctorOk = false) => E.saveVisitMeds("s1", HN, { vn: "V1", items, doctorOk });
async function start() { await S.patientBook(HN); await print(); }

test("แก้จำนวนหลังพิมพ์: พิมพ์ใหม่เฉพาะตัวที่แก้ · ฉลากใช้จำนวนใหม่ · ระบบอัตโนมัติไม่ทับ", async () => {
  await start();
  assert.equal(R.reviewLabel((await row()).review), "พิมพ์แล้ว 1 ครั้ง");
  await save([{ op: "set", id: med("B").id, icode: "B", qty: 60, ...plan({ days: 60 }) }]);
  assert.equal(R.reviewLabel((await row()).review), "รอพิมพ์ใหม่ 1 ฉลาก");
  await S.patientBook(HN);
  const b = await S.patientBook(HN), v = b.visits[0];
  assert.deepEqual([v.ehpWait, v.printable, v.lastEdit.changes[0].kind, v.review.ehp], [true, 2, "qty", undefined]);
  const sheet = await L.labelSheet(HN, { vn: "V1" });
  assert.deepEqual(sheet.items.map((i) => [i.med.icode, i.med.qty, !!i.relabel]).sort(), [["A", 30, false], ["B", 60, true]]);
  await print();
  assert.equal(R.reviewLabel((await row()).review), "พิมพ์แล้ว 2 ครั้ง");
  const m = await E.visitMeds(HN, "V1");
  assert.equal(m.printed, 2);
  assert.ok(m.history.some((h) => h.text === "แก้ยา: LOSARTAN 50 MG · 30 → 60 TAB · พนักงาน A"));
});

test("EHP แก้ตาม = ตรงกัน ไม่เตือน · EHP แก้เป็นค่าอื่น = ให้เลือก · ใช้ตาม EHP / คงที่แก้ไว้", async () => {
  await start();
  await save([{ op: "set", id: med("B").id, icode: "B", qty: 60, ...plan({ days: 60 }) }]);
  line("B").qty = 60;
  let v = (await S.patientBook(HN)).visits[0];
  assert.deepEqual([v.ehpWait, v.review.ehp], [false, undefined], "ตรงกันแล้ว");
  line("B").qty = 90;
  assert.equal(R.reviewLabel((await row()).review), "EHP เปลี่ยน ตรวจสอบ");
  const d = (await E.visitMeds(HN, "V1")).meds.find((m) => m.icode === "B");
  assert.deepEqual([d.qty, d.diff.kind, d.diff.now.qty], [60, "changed", 90]);
  await save([{ op: "keep", id: med("B").id }]);
  assert.equal((await row()).review.ehp, undefined, "คงไว้ = เลิกเตือน");
  line("B").qty = 120;
  assert.equal((await row()).review.ehp, 1, "EHP เปลี่ยนอีก = เตือนใหม่");
  await save([{ op: "ehp", id: med("B").id }]);
  assert.equal((await row()).review.ehp, undefined);
  assert.equal((await L.labelSheet(HN, { vn: "V1" })).items.find((i) => i.med.icode === "B").med.qty, 120);
  assert.equal(med("B").staff_id, null, "กลับไปตาม EHP อัตโนมัติ");
});

test("เปลี่ยน/เพิ่มยาต้องยืนยันกับแพทย์ · EHP เปลี่ยนตามแล้วไม่ซ้ำ", async () => {
  await start();
  const swap = { op: "set", id: med("B").id, icode: "C", qty: 30, ...plan({ times: ["21:00"], meal: null }) };
  await assert.rejects(save([swap]), /ยืนยันกับแพทย์/);
  assert.equal(med("B").active, true, "ไม่ผ่าน = ไม่แก้อะไรเลย");
  await save([swap], true);
  assert.deepEqual([med("B").active, med("C").active, med("C").qty, med("C").relabel], [false, true, 30, true]);
  await S.patientBook(HN);
  assert.equal(med("B").active, false, "ยาเดิมยังอยู่ใน EHP แต่ไม่ถูกลงกลับ");
  assert.equal((await S.patientBook(HN)).visits[0].ehpWait, true);
  // EHP แก้ตาม
  state.tables.his_visit_drug_cache = state.tables.his_visit_drug_cache.filter((l) => !(l.vn === "V1" && l.icode === "B"));
  state.tables.his_visit_drug_cache.push(drug("C", "SIMVASTATIN 20 MG", 30));
  const v = (await S.patientBook(HN)).visits[0];
  assert.deepEqual([v.ehpWait, v.review.ehp, state.tables.hb_meds.filter((m) => m.icode === "C").length], [false, undefined, 1]);
});

test("เปลี่ยนยาแล้ว EHP แก้เป็นยาอื่นอีกตัว = เตือน ไม่ปล่อยให้ยาซ้อนเงียบ ๆ", async () => {
  await start();
  await save([{ op: "set", id: med("B").id, icode: "C", qty: 30, ...plan() }], true);
  state.tables.his_visit_drug_cache = state.tables.his_visit_drug_cache.filter((l) => !(l.vn === "V1" && l.icode === "B"));
  state.tables.his_visit_drug_cache.push(drug("D", "ENALAPRIL 5 MG", 30));
  state.tables.his_rx_usage.push(rx("ENALAPRIL 5 MG", U));
  const v = (await S.patientBook(HN)).visits[0];
  assert.deepEqual([v.review.ehp, med("D").active, med("D").relabel], [1, true, true]);
  await save([{ op: "ehp", id: med("C").id }]);
  assert.equal(med("C").active, false);
});

test("เอาออก · นำยาเดิมกลับ · เพิ่มซ้ำไม่ได้ · จำนวนว่าง/วัคซีน/คนอื่นไม่ได้", async () => {
  await start();
  await save([{ op: "remove", id: med("B").id }]);
  assert.equal((await S.patientBook(HN)).visits[0].review.ehp, undefined);
  assert.equal(med("B").active, false);
  await assert.rejects(save([{ op: "add", icode: "A", qty: 10, ...plan() }], true), /มีใน visit นี้แล้ว/);
  await assert.rejects(save([{ op: "add", icode: "VX", qty: 1, ...plan() }], true), /วัคซีน/);
  await assert.rejects(save([{ op: "add", icode: "C", qty: 0, ...plan() }], true), /ใส่จำนวน/);
  await assert.rejects(save([{ op: "add", icode: "C", qty: 5, ...plan({ times: [] }) }], true), /เลือกเวลา/);
  await assert.rejects(E.visitMeds("000009999", "V1"), (e) => e.status === 404);
  await save([{ op: "add", icode: "B", qty: 15, ...plan({ days: 15 }) }], true);
  assert.equal(state.tables.hb_meds.filter((m) => m.icode === "B").length, 1, "ใช้แถวเดิม");
  assert.deepEqual([med("B").active, med("B").qty], [true, 15]);
});

test("แก้ที่ EHP อย่างเดียวหลังพิมพ์: DocDesk ตามเอง และขึ้นให้พิมพ์ใหม่", async () => {
  await start();
  line("A").qty = 60;
  assert.equal((await row()).review.relabel, 1, "หน้ารายการรู้เองโดยไม่ต้องเปิดสมุด");
  let v = (await S.patientBook(HN)).visits[0];
  assert.deepEqual([v.review.relabel, v.ehpWait], [1, false]);
  assert.equal((await L.labelSheet(HN, { vn: "V1" })).items.find((i) => i.med.icode === "A").med.qty, 60);
  await print();
  assert.equal((await S.patientBook(HN)).visits[0].review.relabel, undefined);
});
