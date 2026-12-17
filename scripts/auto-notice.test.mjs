import { test } from "node:test";
import assert from "node:assert/strict";
const n = await import("../src/lib/auto-notice.ts");

test("แจ้งภาษา: ข้อความต่างชาติที่ยาวพอเท่านั้น", () => {
  assert.equal(n.foreignEnough("谢谢", "zh"), true);
  assert.equal(n.foreignEnough("Can I get my result?", "en"), true);
  assert.equal(n.foreignEnough("OK", "en"), false);
  assert.equal(n.foreignEnough("ขอผลตรวจค่ะ", "th"), false);
});

test("ส่งครั้งเดียว: อ่านชนิดที่เคยส่งจากชื่อผู้ส่ง", () => {
  const s = n.sentKinds([n.noticeSender(["sensitive", "language"]), "ระบบนัด", null]);
  assert.deepEqual([...s].sort(), ["language", "sensitive"]);
  assert.equal(n.sentKinds(["ระบบนัด"]).size, 0);
});

test("ค่าตั้งต้นเปิดทั้งคู่ ปิดได้ทีละอย่าง", () => {
  assert.deepEqual(n.normalizeAutoNotices(undefined), { language: true, sensitive: true });
  assert.deepEqual(n.normalizeAutoNotices({ language: false }), { language: false, sensitive: true });
});

test("ภาษาของลูกค้ายึดภาษาแรก: พิมพ์ไทยผ่านแอปแปลแล้วยังเป็นจีน", () => {
  const first = n.contactLanguageAfter({ language: "th", locked: false }, "我想预约检查", "zh");
  assert.deepEqual(first, { language: "zh", lock: true });
  assert.deepEqual(n.contactLanguageAfter({ language: "zh", locked: true }, "คุณช่วยส่งผลตรวจให้ฉันได้ไหมคะ", "th"), { language: "zh", lock: false });
  // ข้อความสั้นยังไม่ตัดสิน
  assert.deepEqual(n.contactLanguageAfter({ language: "th", locked: false }, "OK", "en"), { language: "th", lock: false });
  // แชทอังกฤษที่ยังไม่ล็อก ลูกค้าส่ง "??" มา ต้องยังเป็นอังกฤษ (เคส Guy 16 ธ.ค.)
  assert.deepEqual(n.contactLanguageAfter({ language: "en", locked: false }, "??", "th"), { language: "en", lock: false });
  assert.deepEqual(n.contactLanguageAfter({ language: null, locked: false }, "OK", "en"), { language: "en", lock: false });
  assert.deepEqual(n.contactLanguageAfter({ language: "th", locked: false }, "สวัสดีค่ะ", "th"), { language: "th", lock: true });
});

test("ฟอร์มจองจากเว็บภาษาอังกฤษไม่ตัดสินภาษาลูกค้า (เคส Halima 17 ธ.ค.: คนไทยเปิดเว็บเป็นอังกฤษ)", async () => {
  const { isWebBookingForm } = await import("../src/lib/web-booking.ts");
  const en = "I would like to book an appointment\nService: Ceftriaxone (Cef-3) antibiotic injection (ฉีดยาปฏิชีวนะ Ceftriaxone (Cef-3))\nPrice: ฿150\nFull name:\nPhone:\nPreferred date:\nPreferred time:";
  assert.equal(isWebBookingForm(en), true);
  assert.equal(isWebBookingForm("ข้อความทั่วไป ไม่ใช่ฟอร์ม", null), false);
  assert.equal(isWebBookingForm("Can I book an appointment tomorrow?"), false);
  assert.deepEqual(n.contactLanguageAfter({ language: null, locked: false }, en, "en", { webForm: true }), { language: "th", lock: false });
  // ต่างชาติจริงพิมพ์เองทีหลัง ยังล็อกเป็นภาษาเขาได้
  assert.deepEqual(n.contactLanguageAfter({ language: "th", locked: false }, "Hello, is the clinic open on Sunday?", "en"), { language: "en", lock: true });
});
