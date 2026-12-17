// ส่วนสูง: ตรวจค่า · ประมาณจากน้ำหนัก/BMI · BMI จากส่วนสูงที่กรอก
import assert from "node:assert/strict";
import { test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const rules = await import("../src/lib/health-book-rules.ts");

test("parseHeight: 50–250 เท่านั้น", () => {
  assert.equal(rules.parseHeight("165"), 165);
  assert.equal(rules.parseHeight(" 165.5 "), 165.5);
  assert.equal(rules.parseHeight(172), 172);
  for (const bad of ["", "abc", "1.65", "49", "251", "16 5", null, undefined, NaN]) assert.equal(rules.parseHeight(bad), null, String(bad));
});

test("heightFromBmi: 74 กก. BMI 28.906 ≈ 160 ซม. · ค่าผิดปกติ = null", () => {
  assert.equal(rules.heightFromBmi(74, 28.906), 160);
  assert.equal(rules.heightFromBmi(59, 24.244), 156);
  assert.equal(rules.heightFromBmi(null, 24), null);
  assert.equal(rules.heightFromBmi(70, 0), null);
  assert.equal(rules.heightFromBmi(500, 1), null);
});

test("bmiFrom: น้ำหนัก/ส่วนสูงที่กรอก", () => {
  assert.equal(rules.bmiFrom(74, 160), 28.9);
  assert.equal(rules.bmiFrom(74, null), null);
  assert.equal(rules.bmiFrom(0, 160), null);
});

test("bodyOf: ค่าที่กรอกมาก่อนค่าประมาณ · ไม่มี HN = ไม่ประมาณ", async () => {
  const store = await import("../src/lib/health-book-store.ts");
  resetDb({ hb_body: [], his_visit_cache: [{ hn: "000000790", vn: "1", visit_date: "2026-12-16", bw: 74, bmi: 28.906 }, { hn: "000000790", vn: "0", visit_date: "2026-11-01", bw: 90, bmi: 20 }] });
  assert.deepEqual(await store.bodyOf("hn:000000790", "000000790"), { heightCm: null, estimate: 160 }, "ใช้ visit ล่าสุด");
  assert.deepEqual(await store.bodyOf("p:abc", null), { heightCm: null, estimate: null });
  state.tables.hb_body.push({ subject: "hn:000000790", height_cm: "161.5" });
  assert.deepEqual(await store.bodyOf("hn:000000790", "000000790"), { heightCm: 161.5, estimate: null });
});
