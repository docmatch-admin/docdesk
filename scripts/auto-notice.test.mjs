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
