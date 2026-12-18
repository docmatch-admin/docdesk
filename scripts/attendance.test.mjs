import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "./fakes/hooks.mjs";
await import(fake("admin"));
const a = await import("../src/lib/attendance-rules.ts");

const row = (o) => ({ id: o.id ?? Math.random().toString(36).slice(2), hn: null, patient_name: "คนไข้", phone: null, purpose_id: null, purpose_text: null, called_at: null, series_id: null, series_label: null, ...o });
const today = "2026-12-16";

test("ช่วงเวลา: ถึงเมื่อวาน · เทียบช่วงก่อนยาวเท่ากัน · เดือนนี้เทียบเดือนก่อน", () => {
  assert.deepEqual(a.attendanceWindow("7", today), { from: "2026-12-09", to: "2026-12-15", prevFrom: "2026-12-02", prevTo: "2026-12-08", fetchFrom: "2026-11-16" });
  const m = a.attendanceWindow("month", today);
  assert.equal(m.from, "2026-12-01"); assert.equal(m.prevFrom, "2026-11-01"); assert.equal(m.prevTo, "2026-11-30");
  assert.equal(a.parseAttendanceRange("x"), "30");
});

test("อัตรามาตามนัดไม่นับวันนี้และนัดยกเลิก · delta เทียบช่วงก่อน", () => {
  const rows = [
    row({ appoint_date: "2026-12-15", status: "attended" }),
    row({ appoint_date: "2026-12-14", status: "attended" }),
    row({ appoint_date: "2026-12-13", status: "attended" }),
    row({ appoint_date: "2026-12-12", status: "no_show" }),
    row({ appoint_date: "2026-12-11", status: "cancelled" }),
    row({ appoint_date: today, status: "no_show" }), // วันนี้ยังไม่นับ
    row({ appoint_date: "2026-12-05", status: "attended" }),
    row({ appoint_date: "2026-12-04", status: "no_show" }),
  ];
  const s = a.summarizeAttendance(rows, { range: "7", today, target: 85, purposeNames: new Map() });
  assert.equal(s.attended, 3); assert.equal(s.noShow, 1); assert.equal(s.cancelled, 1);
  assert.equal(s.rate, 75); assert.equal(s.delta, 25);
  assert.equal(s.days.length, 14);
  assert.equal(s.days.at(-1).pending, true);
  assert.equal(s.days.at(-2).attended, 1);
});

test("ขาดนัดยังไม่ได้โทร: ขาดซ้ำและวัคซีนขึ้นก่อน · โทรแล้วไม่นับ · เกิน 30 วันไม่นับ", () => {
  const rows = [
    row({ id: "late", hn: "1", appoint_date: "2026-12-15", status: "no_show" }),
    row({ id: "vac", hn: "2", appoint_date: "2026-12-10", status: "no_show", series_id: "s", series_label: "เข็ม 4" }),
    row({ id: "rep", hn: "3", appoint_date: "2026-12-01", status: "no_show" }),
    row({ hn: "3", appoint_date: "2026-11-20", status: "no_show", called_at: "x" }),
    row({ id: "called", hn: "4", appoint_date: "2026-12-14", status: "no_show", called_at: "2026-12-15" }),
    row({ id: "old", hn: "5", appoint_date: "2026-11-01", status: "no_show" }),
  ];
  const s = a.summarizeAttendance(rows, { range: "30", today, target: 85, purposeNames: new Map() });
  assert.equal(s.missed.count, 3);
  assert.deepEqual(s.missed.top.map((m) => m.id), ["rep", "vac", "late"]);
  assert.equal(s.missed.top[0].repeat, 2);
});

test("ขาดนัดนับเป็นคน: คนเดียวขาด 2 นัด แสดงแถวเดียว (นัดล่าสุด)", () => {
  const rows = [
    row({ id: "a1", hn: "170", appoint_date: "2026-12-08", status: "no_show" }),
    row({ id: "a2", hn: "170", appoint_date: "2026-11-27", status: "no_show" }),
    row({ id: "b", hn: "4739", appoint_date: "2026-12-08", status: "no_show" }),
  ];
  const s = a.summarizeAttendance(rows, { range: "30", today, target: 85, purposeNames: new Map() });
  assert.equal(s.missed.count, 2);
  assert.deepEqual(s.missed.top.map((m) => m.id).sort(), ["a1", "b"]);
});

test("แยกตามเหตุผลนัด: ใช้ชื่อ preset · 3 อันดับที่มีนัดมากสุด", () => {
  const names = new Map([["p1", "โรคเรื้อรัง-รับยาต่อเนื่อง"]]);
  const rows = [
    row({ appoint_date: "2026-12-10", status: "attended", purpose_id: "p1" }),
    row({ appoint_date: "2026-12-11", status: "no_show", purpose_id: "p1" }),
    row({ appoint_date: "2026-12-12", status: "attended", purpose_text: "ฟังผลแล็บ" }),
  ];
  const s = a.summarizeAttendance(rows, { range: "30", today, target: 85, purposeNames: names });
  assert.deepEqual(s.reasons, [{ name: "โรคเรื้อรัง-รับยาต่อเนื่อง", total: 2, rate: 50 }, { name: "ฟังผลแล็บ", total: 1, rate: 100 }]);
});

test("ขาดนัดแต่มาคลินิกวันอื่น: ±7 วัน ใกล้สุด · ไม่นับ visit ตอนทำนัด · ไม่นับ visit ของนัดอื่นที่มาแล้ว", () => {
  assert.equal(a.cameNear("2026-12-15", ["2026-12-18"], "2026-12-01"), "2026-12-18");
  assert.equal(a.cameNear("2026-12-15", ["2026-12-13", "2026-12-20"], "2026-12-01"), "2026-12-13");
  assert.equal(a.cameNear("2026-12-15", ["2026-12-23"], "2026-12-01"), null, "เกิน 7 วัน");
  assert.equal(a.cameNear("2026-12-15", ["2026-12-10"], "2026-12-10"), null, "visit ตอนทำนัด");
  assert.equal(a.cameNear("2026-12-17", ["2026-12-10"], "2026-12-03", ["2026-12-10"]), null, "visit เป็นของนัดอื่น");
});

test("ขาดนัดที่มาวันอื่น: ยังนับเป็นขาดนัดในอัตรา · ในรายการโทรอยู่ท้ายพร้อมวันที่มาและการวินิจฉัย", () => {
  const rows = [
    row({ id: "x1", appoint_date: "2026-12-14", status: "no_show" }),
    row({ id: "x2", hn: "77", appoint_date: "2026-12-13", status: "no_show" }),
    row({ id: "x3", appoint_date: "2026-12-12", status: "attended" }),
  ];
  const came = new Map([["x1", { date: "2026-12-15", dx: "Z48.0 ล้างแผล" }]]);
  const s = a.summarizeAttendance(rows, { range: "7", today, target: 85, purposeNames: new Map(), came });
  assert.equal(s.noShow, 2); assert.equal(s.rate, 33); assert.equal(s.cameOther, 1);
  assert.deepEqual(s.missed.top.map((m) => [m.id, m.came?.dx ?? null]), [["x2", null], ["x1", "Z48.0 ล้างแผล"]]);
});
