// คำแนะนำจากผลแล็บ + พักผลที่พบโรค · npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import "./fakes/hooks.mjs";

const A = await import("../src/lib/lab-advice.ts");
const v = (name, value_text, extra = {}) => ({ name, value_text, value_num: Number.isFinite(Number(value_text)) ? Number(value_text) : null, flag: null, ref_text: null, ...extra });

test("อ่านผลบวก/ลบ", () => {
  assert.equal(A.stdResult("hbsag", "Negative", null), "neg");
  assert.equal(A.stdResult("syphilis", "Non Reactive", null), "neg");
  assert.equal(A.stdResult("hiv", "Reactive", null), "pos");
  assert.equal(A.stdResult("antihbs", "< 2", null), "neg");
  assert.equal(A.stdResult("antihbs", "125.4", 125.4), "pos");
  assert.equal(A.stdResult("syphilis", "1:8", null), "pos");
});

test("พบโรค = พักผล · ภูมิไม่มีไม่ใช่โรค", () => {
  assert.equal(A.diseaseFound([v("HBsAg", "Positive")]), true);
  assert.equal(A.diseaseFound([v("Anti-HIV", "Reactive")]), true);
  assert.equal(A.diseaseFound([v("VDRL", "Non Reactive"), v("Anti-HBs", "< 2")]), false);
  assert.equal(A.diseaseFound([v("FBS", "250")]), false);
});

test("ไม่มีภูมิตับอักเสบบี → แนะนำวัคซีน 3 เข็ม · มีเชื้อ ไม่แนะนำวัคซีน", () => {
  const a = A.labAdvice([v("HBsAg", "Negative"), v("Anti-HBs", "< 2")]);
  assert.equal(a[0].vaccine, "hbv");
  assert.match(a[0].text, /3 เข็ม/);
  assert.equal(A.labAdvice([v("HBsAg", "Positive"), v("Anti-HBs", "< 2")]).some((x) => x.vaccine), false);
  assert.match(A.labAdvice([v("HBsAg", "Negative")])[0].text, /ตรวจภูมิคุ้มกัน/);
  assert.equal(A.labAdvice([v("Anti-HAV IgG", "Negative")])[0].vaccine, "hav");
  assert.equal(A.adviceLine(a, "th"), "คำแนะนำ: ควรฉีดวัคซีนไวรัสตับอักเสบบี");
});

test("ระดับ: ไม่มีภูมิ/พบโรค = ผิดปกติ · ผลลบ = ปกติ", () => {
  assert.equal(A.labLevel(v("Anti-HBs", "< 2")), "abn");
  assert.equal(A.labLevel(v("HBsAg", "Negative", { ref_text: "Negative" })), "ok");
  assert.equal(A.labLevel(v("VDRL", "Reactive")), "abn");
});
