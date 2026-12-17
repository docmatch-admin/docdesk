import { test } from "node:test";
import assert from "node:assert/strict";
const m = await import("../supabase/functions/_shared/attendance-match.ts");

test("มาวันนัด = มาตามนัด", () => {
  assert.deepEqual(m.decideAttendance("2026-12-15", ["2026-12-15"], "2026-12-01"), { status: "attended" });
});
test("มาก่อน/หลังวันนัดไม่เกิน 7 วัน = มาผิดนัด (เลือกวันที่ใกล้สุด)", () => {
  assert.deepEqual(m.decideAttendance("2026-12-15", ["2026-12-18"], "2026-12-01"), { status: "wrong_date", on: "2026-12-18" });
  assert.deepEqual(m.decideAttendance("2026-12-15", ["2026-12-13", "2026-12-20"], "2026-12-01"), { status: "wrong_date", on: "2026-12-13" });
  assert.deepEqual(m.decideAttendance("2026-12-15", ["2026-12-14", "2026-12-16"], "2026-12-01"), { status: "wrong_date", on: "2026-12-16" }, "เท่ากันเลือกมาช้า");
});
test("เกิน 7 วัน หรือเป็น visit วันที่ลงนัด = ไม่มาตามนัด", () => {
  assert.deepEqual(m.decideAttendance("2026-12-15", ["2026-12-23"], "2026-12-01"), { status: "no_show" });
  assert.deepEqual(m.decideAttendance("2026-12-15", ["2026-12-10"], "2026-12-10"), { status: "no_show" }, "visit ตอนทำนัดไม่นับ");
});
test("HN เติม 0 ข้างหน้าเทียบกันได้", () => {
  const by = m.visitDatesByHn([{ hn: "000005077", date: "2026-12-14" }, { hn: "5077", date: "2026-12-15" }]);
  assert.deepEqual([...by.get(m.normHn("5077"))].sort(), ["2026-12-14", "2026-12-15"]);
});

test("visit ที่นัดอื่นใช้ไปแล้วไม่นับซ้ำ (เข็ม 3 มาวันที่ 10 ไม่ใช่เข็ม 4 มาผิดนัด)", () => {
  assert.deepEqual(m.decideAttendance("2026-12-17", ["2026-12-10"], "2026-12-03", ["2026-12-10"]), { status: "no_show" });
  assert.deepEqual(m.decideAttendance("2026-12-11", ["2026-12-14", "2026-12-12"], "2026-12-01", ["2026-12-14"]), { status: "wrong_date", on: "2026-12-12" });
});
