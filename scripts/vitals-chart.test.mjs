// กราฟค่าสุขภาพ: ทุกครั้งที่วัด เฉลี่ยรายสัปดาห์ ระยะห่าง · แผงยา/รูปยา · npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb } = await import(fake("admin"));
const C = await import("../src/lib/vitals-chart.ts");
const L = await import("../src/lib/home-looks-rules.ts");
const S = await import("../src/lib/health-book-store.ts");
const NOW = Date.parse("2027-01-04T05:00:00Z");
const bp = (id, at, sys, dia) => ({ id, subject: "hn:000005077", kind: "bp", sys, dia, pulse: null, glucose: null, meal: null, measured_at: at, source: "self" });

test("วันเดียววัดสองครั้ง ได้ครบทั้งสองค่า · กินยารายวัน · ค่าเก่ากว่าช่วงไม่มา", async () => {
  resetDb({
    channels: [{ id: "line", type: "line" }], contacts: [{ id: "c", channel_id: "line", external_id: "U1" }], conversations: [{ id: "v", contact_id: "c" }],
    patient_links: [{ conversation_id: "v", hn: "000005077", role: "patient", patient_name: "ก", linked_at: "2026-01-01T00:00:00Z" }], hb_people: [], settings: [],
    hb_vitals: [bp("a", "2027-01-03T00:00:00Z", 150, 92), bp("b", "2027-01-03T13:00:00Z", 128, 80), bp("c", "2026-12-10T00:00:00Z", 160, 90)],
    hb_meds: [{ id: "m", subject: "hn:000005077", name: "X", times: ["08:00", "18:00"], start_date: "2026-12-01", end_date: null, active: true, source: "clinic" }],
    hb_med_logs: [{ med_id: "m", day: "2027-01-03", slot: "08:00", taken_at: "2027-01-03T01:00:00Z" }],
  });
  const d = await S.vitalsData("U1", "hn:000005077", "bp", NOW, 7);
  assert.deepEqual(d.points.map((p) => p.id), ["a", "b"]);
  assert.deepEqual([d.summary.sys, d.summary.dia, d.summary.n], [139, 86, 2]);
  assert.deepEqual(d.doses["2027-01-03"], { got: 1, all: 2 });
  assert.equal(Object.keys(d.doses).length, 7);
  assert.equal((await S.vitalsData("U1", "hn:000005077", "bp", NOW, 30)).points.length, 3);
  const q = await S.vitalsData("U1", "hn:000005077", "bp", NOW, 90);
  assert.deepEqual(q.points.map((p) => p.n), [1, 2]);
  assert.equal(q.summary.n, 3);
});
test("เฉลี่ยรายสัปดาห์: น้ำตาลก่อน/หลังอาหารไม่ปนกัน", () => {
  const g = (id, at, glucose, meal) => ({ id, at, sys: null, dia: null, glucose, meal, source: "self", n: 1 });
  const w = C.weekly([g("1", "2027-01-03T00:00:00Z", 100, "before"), g("2", "2027-01-03T01:00:00Z", 120, "before"), g("3", "2027-01-03T12:00:00Z", 180, "after")], "2027-01-04");
  assert.deepEqual(w.map((x) => [x.meal, x.glucose, x.n]).sort(), [["after", 180, 1], ["before", 110, 2]]);
});
test("ระยะห่างตามเวลาจริง แต่ไม่ชิดเกินและไม่ล้น", () => {
  const x = C.spreadX([0, 1, 100], 0, 300, 30);
  assert.deepEqual(x, [0, 30, 300]);
  const many = C.spreadX([0, 99, 100], 0, 300, 30);
  assert.deepEqual(many, [0, 270, 300]);
  const tight = C.spaceOut(Array(50).fill(10), 0, 100, 5);
  assert.ok(tight.every((v, i) => v >= -0.001 && v <= 100.001 && (!i || v > tight[i - 1])));
  assert.deepEqual(C.spreadX([5], 0, 300, 30), [150]);
});
test("ช่วงที่ไม่รู้จัก = 7 วัน", () => assert.deepEqual([7, 30, 90, 365, "x", undefined].map(C.parseRange), [7, 30, 90, 7, 7, 7]));
test("แผงยา: จัด 4 ช่วง · รูปตามหน่วย ไม่รู้ชนิดไม่เดาเป็นเม็ด", () => {
  const g = L.groupPeriods([{ time: "08:00", meal: null, items: [{ medId: "a", name: "A", dose: "1 เม็ด", taken: false }] }, { time: "21:00", meal: null, items: [{ medId: "a", name: "A", dose: "1 เม็ด", taken: true }] }]);
  assert.deepEqual(L.PERIODS.map((p) => g[p].length), [1, 0, 0, 1]);
  assert.deepEqual([["A", "1 เม็ด"], ["B CAP", "1 แคปซูล"], ["C EYE DROP", "1-2 หยด"], ["D SYRUP", "1 ช้อนชา"], ["E", null]].map(([n, d]) => L.pillShape(n, d)), ["tablet", "capsule", "drop", "bottle", "bottle"]);
});
