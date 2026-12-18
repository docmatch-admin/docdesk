import { test } from "node:test";
import assert from "node:assert/strict";
const m = await import("../supabase/functions/_shared/attendance-match.ts");

test("มาวันนัด = มาตามนัด · มาวันอื่น = ไม่มาตามนัด (ไม่มีสถานะมาผิดนัดแล้ว)", () => {
  assert.deepEqual(m.decideAttendance("2026-12-15", ["2026-12-15"]), { status: "attended" });
  assert.deepEqual(m.decideAttendance("2026-12-15", ["2026-12-14", "2026-12-16"]), { status: "no_show" });
  assert.deepEqual(m.decideAttendance("2026-12-15", []), { status: "no_show" });
});
test("HN เติม 0 ข้างหน้าเทียบกันได้", () => {
  const by = m.visitDatesByHn([{ hn: "000005077", date: "2026-12-14" }, { hn: "5077", date: "2026-12-15" }]);
  assert.deepEqual([...by.get(m.normHn("5077"))].sort(), ["2026-12-14", "2026-12-15"]);
});
