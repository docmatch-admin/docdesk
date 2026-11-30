// ทดสอบนัดซ้ำ: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

await import(fake("admin"));

const { repeatDate, repeatInterval } = await import("../src/lib/appointment-repeat.ts");

test("ใช้ระยะจากนัดก่อนหน้า", () => {
  assert.deepEqual(repeatInterval({ thisDate: "2026-11-30", prevDate: "2026-09-01" }), { days: 90, source: "previous" });
});
test("ไม่มีนัดก่อน ใช้ default_days ของเหตุผลนัด (ยาคุม 3 เดือน)", () => {
  assert.deepEqual(repeatInterval({ thisDate: "2026-11-30", presetDays: 90 }), { days: 90, source: "preset" });
});
test("ระยะสั้นกว่า 7 วันไม่เด้งอัตโนมัติ", () => {
  assert.equal(repeatInterval({ thisDate: "2026-11-30", prevDate: "2026-11-27", createdDate: "2026-11-27" }), null);
});
test("ปุ่มกดเอง ใช้ระยะที่ลงนัดไว้ล่วงหน้าได้", () => {
  assert.deepEqual(repeatInterval({ thisDate: "2026-11-30", createdDate: "2026-11-27", allowBooked: true }), { days: 3, source: "booked" });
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
