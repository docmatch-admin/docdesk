// ยาใกล้หมด: เลือกเฉพาะยาประจำ ได้รอบใหม่แล้วหายไป · รายชื่อเจ้าหน้าที่ · npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const { refillOf, refillText } = await import("../src/lib/refill-rules.ts");
const S = await import("../src/lib/refill-store.ts");

const T = "2027-01-04", NOW = Date.parse(`${T}T03:00:00Z`);
const med = (o = {}) => ({ id: o.id ?? "1", subject: "hn:000005077", name: "AMLODIPINE 5 MG", start_date: "2026-12-08", end_date: "2027-01-07", source: "clinic", active: true, prn: false, ...o });
const no = () => false;

test("ยาประจำหมดใน 7 วัน = ขึ้น · เกิน 7 วันยังไม่ขึ้น · หมดไปแล้วไม่เกิน 14 วันยังขึ้น", () => {
  assert.deepEqual(refillOf([med()], T, no), { endDate: "2027-01-07", daysLeft: 3, names: ["AMLODIPINE 5 MG"] });
  assert.equal(refillOf([med({ end_date: "2027-01-12" })], T, no), null);
  assert.equal(refillOf([med({ end_date: "2027-01-02" })], T, no).daysLeft, -2);
  assert.equal(refillOf([med({ end_date: "2026-12-20", start_date: "2026-11-20" })], T, no), null);
});
test("ยาสั้น ยาใช้เมื่อมีอาการ ยากินจนหมด ยาที่บันทึกเอง = ไม่ขึ้น", () => {
  assert.equal(refillOf([med({ start_date: "2027-01-01" })], T, no), null);
  assert.equal(refillOf([med({ prn: true })], T, no), null);
  assert.equal(refillOf([med()], T, () => true), null);
  assert.equal(refillOf([med({ source: "self" })], T, no), null);
});
test("ได้ยารอบใหม่แล้ว (หมดทีหลังหรือไม่มีวันหมด) = ไม่ขึ้น", () => {
  assert.equal(refillOf([med(), med({ start_date: "2027-01-04", end_date: "2027-02-03" })], T, no), null);
  assert.equal(refillOf([med(), med({ end_date: null })], T, no), null);
  assert.equal(refillOf([med({ end_date: null }), med()], T, no), null);
});
test("ข้อความเหลือกี่วัน", () => { assert.deepEqual([3, 0, -2].map(refillText), ["เหลือ 3 วัน", "หมดวันนี้", "หมดแล้ว 2 วัน"]); });

beforeEach(() => resetDb({ hb_meds: [med(), med({ id: "2", subject: "hn:000005210" }), med({ id: "3", subject: "p:x" })], appointments: [{ hn: "5210", appoint_date: "2027-01-06", status: "scheduled" }], hb_refill_contacts: [] }));
test("รายชื่อ: มีนัดแล้วไม่ต้องติดต่อ · กดติดต่อแล้ว/ยกเลิกได้ · ไม่รวมคนที่ไม่มี HN", async () => {
  let rows = await S.refillRows([], NOW);
  assert.deepEqual(rows.map((r) => [r.hn, S.refillPending(r)]).sort(), [["000005077", true], ["000005210", false]]);
  await S.markRefill("000005077", "2027-01-07", "staff1", true);
  rows = await S.refillRows([], NOW);
  assert.equal(rows.filter(S.refillPending).length, 0);
  await S.markRefill("000005077", "2027-01-07", "staff1", false);
  assert.equal(state.tables.hb_refill_contacts.length, 0);
});
