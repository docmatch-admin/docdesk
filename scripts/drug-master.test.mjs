// ข้อมูลยากลางจากระบบยา: ดึงมาเก็บ ส่งเฉพาะของใหม่ ไม่ส่งวนไปมา ระบบยาล่มไม่กระทบ · npm test
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const M = await import("../src/lib/drug-master.ts");
const plan = (dose) => ({ dose, method: "รับประทาน", meal: "after", times: ["08:00"], prn: false, altDay: false, note: "" });
const label = (th, confirmed) => ({ th_name: th, form_th: "ยาเม็ด", form_en: "tablet", ind_th: "ลดความดัน", ind_en: "", warn_th: "ระวัง", warn_en: "", repack: false, confirmed });
const NOW = Date.parse("2027-01-03T03:00:00Z"), realFetch = globalThis.fetch;
let calls, master, down;
beforeEach(() => {
  process.env.RCPT_PATIENT_TOKEN = "t"; calls = []; master = []; down = false;
  globalThis.fetch = async (url, init) => {
    const fn = String(url).split("/").pop(), body = JSON.parse(init.body); calls.push([fn, body]);
    if (down) return { ok: false, status: 500 };
    return { ok: true, json: async () => (fn === "docdesk_drug_master" ? { now: "2027-01-03T03:00:01Z", drugs: master } : 0) };
  };
  resetDb({ settings: [], hb_drug_looks: [], hb_drug_presets: [{ icode: "A", name: "A", plan: plan("1 เม็ด"), updated_at: "2026-12-01T00:00:00Z" }],
    hb_drug_labels: [{ icode: "A", name: "A", ...label("เก่า", false), last_exp: "01/01/71", updated_at: "2026-12-01T00:00:00Z" }] });
});
afterEach(() => { globalThis.fetch = realFetch; delete process.env.RCPT_PATIENT_TOKEN; });

test("ครั้งแรก: ส่งของที่มีไปก่อน แล้วใช้ของระบบยา · วันหมดอายุล่าสุดไม่หาย", async () => {
  master = [{ icode: "A", name: "A", plan: plan("2 เม็ด"), ...label("ใหม่", true), looks: [{ from_date: "2000-01-01", shape: "round", color1: "yellow", color2: null, scored: true, coated: false }] }];
  assert.equal(await M.masterOn(), false);
  assert.equal(await M.syncDrugMaster(0, NOW), 1);
  assert.deepEqual(calls.map((c) => c[0]), ["docdesk_drug_master_put", "docdesk_drug_master"]);
  assert.equal(calls[0][1].p_rows[0].label.th_name, "เก่า");
  assert.equal(state.tables.hb_drug_presets[0].plan.dose, "2 เม็ด");
  assert.deepEqual([state.tables.hb_drug_labels[0].th_name, state.tables.hb_drug_labels[0].confirmed, state.tables.hb_drug_labels[0].last_exp], ["ใหม่", true, "01/01/71"]);
  assert.equal(state.tables.hb_drug_looks[0].color1, "yellow");
  assert.equal(await M.masterOn(), true);
});
test("รอบถัดไป: ไม่มีอะไรเปลี่ยน = ไม่ส่งกลับ ไม่เขียนซ้ำ · ยังไม่ถึงเวลา = ไม่เรียก", async () => {
  master = [{ icode: "A", name: "A", plan: plan("1 เม็ด"), ...label("เก่า", false), looks: [] }];
  await M.syncDrugMaster(0, NOW); calls = [];
  assert.equal(state.tables.hb_drug_labels[0].updated_at, "2026-12-01T00:00:00Z");
  assert.equal(await M.syncDrugMaster(60_000, NOW + 30_000), null); assert.equal(calls.length, 0);
  await M.syncDrugMaster(60_000, NOW + 90_000);
  assert.deepEqual(calls.map((c) => c[0]), ["docdesk_drug_master"]); assert.equal(calls[0][1].p_since, "2027-01-03T03:00:01Z");
});
test("เปลี่ยนวันที่เริ่มของรูป: แถวเก่าหาย · ยาที่ระบบยายังไม่มีรูป ไม่ลบของเดิม", async () => {
  state.tables.hb_drug_looks = [{ icode: "A", from_date: "2026-12-01", shape: "oval", color1: "red" }, { icode: "B", from_date: "2026-12-01", shape: "oval", color1: "red" }];
  master = [{ icode: "A", name: "A", plan: null, ...label("เก่า", false), looks: [{ from_date: "2027-01-01", shape: "round", color1: "blue", color2: null, scored: false, coated: true }] }, { icode: "B", name: "B", plan: null, ...label("", false), looks: [] }];
  await M.syncDrugMaster(0, NOW);
  assert.deepEqual(state.tables.hb_drug_looks.map((x) => `${x.icode} ${x.from_date}`).sort(), ["A 2027-01-01", "B 2026-12-01"]);
});
test("ระบบยาล่มหรือยังไม่ติดตั้ง: ข้อมูลเดิมอยู่ครบ และไม่ถือว่าเชื่อมแล้ว", async () => {
  down = true;
  await assert.rejects(() => M.syncDrugMaster(0, NOW));
  assert.equal(state.tables.hb_drug_labels[0].th_name, "เก่า"); assert.equal(await M.masterOn(), false);
  delete process.env.RCPT_PATIENT_TOKEN; assert.equal(await M.syncDrugMaster(0, NOW), null);
});
