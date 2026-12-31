// เทเลเมดอ่านสมุดสุขภาพ: อ่านอย่างเดียว · ต้องมีรหัสลับ · ผลที่ยังไม่แจ้งคนไข้มีป้าย
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const SECRET = "s".repeat(40);
Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://sb.test", SUPABASE_SERVICE_ROLE_KEY: "svc-key", TELEMED_URL: "https://tele.test", TELEMED_INTEGRATION_SECRET: SECRET, NEXT_PUBLIC_LINE_HEALTH_LIFF_ID: "123-abc" });
const { resetDb, state } = await import(fake("admin"));
const { subjectOfHn } = await import("../src/lib/health-book-rules.ts");
const B = await import("../src/lib/telemed-book.ts");
const { POST } = await import("../src/app/api/integrations/telemed/book/route.ts");

const NOW = Date.parse("2026-12-31T03:00:00Z"), S = subjectOfHn("000000790"), OTHER = subjectOfHn("000000888");
const bp = (sys, dia, at, subject = S) => ({ id: `${subject}${at}`, subject, kind: "bp", sys, dia, pulse: 70, glucose: null, meal: null, measured_at: at, source: "self" });
const med = (id, extra = {}) => ({ id, subject: S, name: "metformin 500 mg", dose: "1 เม็ด", times: ["08:00"], meal: "after", method: null, note: null, prn: false, alt_day: false, start_date: "2026-12-01", end_date: null, source: "clinic", active: true, created_at: "2026-12-01", ...extra });
const lab = (id, at, extra = {}) => ({ id, patient_id: "000000790", order_datetime: at, notified_at: null, first_viewed_at: null, pdf_path: "x.pdf", values_status: "done", doctor_hold: false, doctor_released_at: null, ...extra });
const val = (result_id, name, value_text, flag, sort) => ({ id: `${result_id}${name}`, result_id, name, value_text, value_num: Number(value_text), unit: "mg/dL", ref_text: "70 - 99", flag, section: "", page: 1, sort });
beforeEach(() => resetDb({
  settings: [], patients: [{ hn: "790", full_name: "สมมติ ทดสอบ" }], his_patient_cache: [], appointments: [], appointment_series: [], appointment_series_templates: [], his_rx_usage: [],
  his_visit_cache: [["V1", "000000790", "2026-11-02", "ความดันสูง"], ["V2", "790", "2026-12-10", "เบาหวาน"], ["V3", "000000888", "2026-12-30", "คนอื่น"]].map(([vn, hn, visit_date, diagnosis]) => ({ vn, hn, visit_date, visit_time: "09:10", doctor_name: "พญ.ตัวอย่าง", rights: "x", diagnosis, age_y: 50 })),
  his_visit_drug_cache: [{ vn: "V2", icode: "1", drug_name: "metformin 500 mg", qty: 60, unit: "เม็ด", usage_text: "1x2" }],
  hb_vitals: [bp(150, 95, "2026-12-30T01:00:00Z"), bp(118, 76, "2026-12-20T01:00:00Z"), bp(99, 60, "2026-12-31T01:00:00Z", OTHER)],
  hb_meds: [med("m1"), med("m2", { name: "หมดแล้ว", end_date: "2026-12-30" }), med("m3", { active: false }), med("m4", { subject: OTHER })],
  hb_vaccines: [{ id: "v1", subject: S, name: "ไข้หวัดใหญ่", dose_no: 1, dose_total: null, given_on: "2026-05-01", next_due: null, place: null, source: "self" }],
  lab_results: [lab("L1", "2026-12-10T02:00:00Z"), lab("L2", "2026-11-10T02:00:00Z", { notified_at: "2026-11-11" }), lab("L3", "2026-10-10T02:00:00Z", { notified_at: "2026-10-11", doctor_hold: true }), lab("L4", "2026-12-20T02:00:00Z", { patient_id: "000000888" })],
  lab_result_values: [val("L1", "Creatinine", "80", null, 1), val("L1", "Glucose", "180", "H", 2), val("L4", "Glucose", "300", "H", 1)],
}));
const call = (body, secret = SECRET) => POST(new Request("https://d.test/x", { method: "POST", headers: { "x-telemed-secret": secret }, body: JSON.stringify(body) }));

test("สมุดของ HN: เฉพาะคนนี้ ยาที่ยังใช้ ค่าล่าสุดก่อน และไม่เขียนอะไรลงฐาน", async () => {
  const before = JSON.stringify(state.tables);
  const b = await B.telemedBook("790", NOW);
  assert.equal(b.name, "สมมติ ทดสอบ");
  assert.deepEqual(b.bp.map((x) => x.sys), [150, 118]); assert.ok(b.bp[0].label);
  assert.deepEqual(b.meds.map((m) => m.name), ["METFORMIN 500 MG"]); assert.ok(b.meds[0].usage.includes("1 เม็ด"));
  assert.deepEqual(b.vaccines.map((v) => [v.name, v.self]), [["ไข้หวัดใหญ่", true]]);
  assert.equal(JSON.stringify(state.tables), before, "อ่านอย่างเดียว");
});

test("ผลแล็บ: ผิดปกติขึ้นก่อน · ยังไม่แจ้งคนไข้ / พักให้แพทย์แจ้ง ต้องบอก", async () => {
  const { labs } = await B.telemedBook("790", NOW);
  assert.deepEqual(labs.map((l) => [l.id, l.told, l.hold]), [["L1", false, false], ["L2", true, false], ["L3", false, true]]);
  assert.deepEqual(labs[0].values.map((v) => v.name), ["Glucose", "Creatinine"]);
});

test("ประวัติ visit: เฉพาะคนนี้ ล่าสุดก่อน พร้อมยาที่ได้ ไม่ส่งสิทธิ์รักษา", async () => {
  const { visits } = await B.telemedBook("790", NOW);
  assert.deepEqual([visits.total, visits.list.map((v) => v.diagnosis)], [2, ["เบาหวาน", "ความดันสูง"]]);
  assert.deepEqual([visits.list[0].drugs[0].name, visits.list[0].drugs[0].qty], ["METFORMIN 500 MG", 60]);
  assert.ok(!("rights" in visits.list[0]));
});

test("HN แบบมีศูนย์นำหน้า = คนเดียวกัน", async () => {
  const a = await B.telemedBook("790", NOW);
  assert.deepEqual(await B.telemedBook("000000790", NOW), a); assert.equal(a.labs.length, 3); assert.equal(a.bp.length, 2);
});

test("route: ไม่มีรหัส = 401 · ไม่ส่ง HN = ลิงก์อย่างเดียว · HN ว่าง = 400 · ไม่เก็บแคช", async () => {
  assert.equal((await call({ hn: "790" }, "x")).status, 401);
  assert.deepEqual(await (await call({})).json(), { url: "https://liff.line.me/123-abc" });
  assert.equal((await call({ hn: " " })).status, 400);
  const r = await call({ hn: "790" });
  assert.equal(r.headers.get("cache-control"), "no-store"); assert.equal((await r.json()).book.hn, "000000790");
});
