// ทดสอบนัดซ้ำ: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

await import(fake("admin"));
const { repeatDate, repeatDays } = await import("../src/lib/appointment-repeat.ts");

test("ระยะ = วันที่ลงนัดถึงวันนัด (ยาคุม 3 เดือน)", () => {
  assert.equal(repeatDays("2026-09-01", "2026-11-30"), 90);
});
test("ไม่รู้วันที่ลงนัด = ไม่มีนัดซ้ำ", () => {
  assert.equal(repeatDays(null, "2026-11-30"), null);
});
test("ระยะสั้นกว่า 7 วันไม่เด้งอัตโนมัติ แต่ปุ่มกดเองใช้ได้", () => {
  assert.equal(repeatDays("2026-11-27", "2026-11-30"), null);
  assert.equal(repeatDays("2026-11-27", "2026-11-30", 1), 3);
});
test("นัดวันเดียวกับที่ลงนัด ไม่มีระยะ", () => {
  assert.equal(repeatDays("2026-11-30", "2026-11-30", 1), null);
});
test("วันนัดครั้งต่อไป = วันที่มา + ระยะ", () => {
  assert.equal(repeatDate("2026-11-30", 90), "2027-02-28");
});
test("popup นัดซ้ำอยู่นอกเมนูซ้าย (เมนูซ้ายซ่อนบนมือถือ/ตอนย่อ)", async () => {
  const { readFileSync } = await import("node:fs");
  const layout = readFileSync("src/app/(staff)/layout.tsx", "utf8");
  const nav = layout.slice(layout.indexOf('<nav className="nav">'), layout.indexOf("</nav>"));
  assert.doesNotMatch(nav, /<RepeatPrompt/);
  assert.match(layout, /<RepeatPrompt \/>/);
});
