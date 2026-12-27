// ทดสอบใบรับมัดจำ: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { bahtText, depositNo, cleanSlipReading, depositInputError, looksSameTransfer, normPhone, normHn, bangkokYearBe } = await import("../src/lib/deposit-rules.ts");

test("เลขใบรับมัดจำ DP + ปี พ.ศ. 2 หลัก + 5 หลัก", () => {
  assert.equal(depositNo(2569, 1), "DP69-00001");
  assert.equal(depositNo(2570, 12345), "DP70-12345");
});
test("ปี พ.ศ. ตามเวลาไทย (31 ธ.ค. 17:30 UTC = 1 ม.ค. ไทย)", () => {
  assert.equal(bangkokYearBe(Date.parse("2026-12-31T17:30:00Z")), 2570);
  assert.equal(bangkokYearBe(Date.parse("2026-12-31T16:30:00Z")), 2569);
});
test("จำนวนเงินเป็นตัวหนังสือ", () => {
  assert.equal(bahtText(500), "ห้าร้อยบาทถ้วน");
  assert.equal(bahtText(1250.5), "หนึ่งพันสองร้อยห้าสิบบาทห้าสิบสตางค์");
  assert.equal(bahtText(21), "ยี่สิบเอ็ดบาทถ้วน");
  assert.equal(bahtText(11), "สิบเอ็ดบาทถ้วน");
  assert.equal(bahtText(101), "หนึ่งร้อยเอ็ดบาทถ้วน");
  assert.equal(bahtText(1_000_000), "หนึ่งล้านบาทถ้วน");
  assert.equal(bahtText(0.25), "ยี่สิบห้าสตางค์");
});
test("อ่านสลิป: ทำความสะอาดค่าจาก AI", () => {
  const r = cleanSlipReading({ amount: "1,500.00", paid_at: "2026-11-30T14:05:00+07:00", payer_name: " นาย ก ", bank: "KBank", slip_ref: "0153 3412 AB", is_slip: true });
  assert.equal(r.amount, 1500);
  assert.equal(r.paid_at, "2026-11-30T07:05:00.000Z");
  assert.equal(r.payer_name, "นาย ก");
  assert.equal(r.slip_ref, "01533412AB");
  const bad = cleanSlipReading({ amount: -5, paid_at: "เมื่อวาน", is_slip: false });
  assert.equal(bad.amount, null);
  assert.equal(bad.paid_at, null);
  assert.equal(bad.is_slip, false);
});
test("ตรวจฟอร์ม", () => {
  assert.equal(depositInputError({ customer_name: "", amount: 500, paid_at: "2026-11-30T07:00:00Z" }), "กรอกชื่อลูกค้า");
  assert.equal(depositInputError({ customer_name: "ก", amount: 0, paid_at: "2026-11-30T07:00:00Z" }), "กรอกยอดเงินมัดจำ");
  assert.equal(depositInputError({ customer_name: "ก", amount: 500, paid_at: null }), "กรอกวันเวลาที่โอน");
  assert.equal(depositInputError({ customer_name: "ก", amount: 500, paid_at: "2026-11-30T07:00:00Z" }), null);
});
test("สลิปซ้ำแบบไม่มีเลขอ้างอิง", () => {
  assert.equal(looksSameTransfer({ amount: 500, paid_at: "2026-11-30T07:00:00Z" }, { amount: 500, paid_at: "2026-11-30T07:01:30Z" }), true);
  assert.equal(looksSameTransfer({ amount: 500, paid_at: "2026-11-30T07:00:00Z" }, { amount: 500, paid_at: "2026-11-30T07:05:00Z" }), false);
  assert.equal(looksSameTransfer({ amount: 500, paid_at: "2026-11-30T07:00:00Z" }, { amount: 600, paid_at: "2026-11-30T07:00:00Z" }), false);
});
test("จับคู่เบอร์/HN", () => {
  assert.equal(normPhone("+66 81-234-5678"), "0812345678");
  assert.equal(normHn("000004807"), "4807");
});
test("ยอดเท่ากันโอนเวลาใกล้กัน แต่เลขอ้างอิงต่างกัน = คนละรายการ (ไม่บล็อกว่าซ้ำ)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("src/lib/deposit-store.ts", "utf8");
  assert.match(src, /\.find\(\(d\) => !\(b\.slip_ref && d\.slip_ref\) && looksSameTransfer\(/);
  const sql = readFileSync("supabase/migrations/074_deposits.sql", "utf8");
  assert.match(sql, /grant execute on function next_deposit_seq\(int\) to service_role;/);
});

test("มัดจำเลยวันนัด: นับตั้งแต่วันถัดไป เฉพาะที่ยังค้าง", async () => {
  const { depositOverdue } = await import("../src/lib/deposit-rules.ts");
  const o = (status, appoint_date) => depositOverdue({ status, appoint_date }, "2026-12-28");
  assert.deepEqual([o("open", "2026-12-27"), o("open", "2026-12-28"), o("open", null), o("used", "2026-12-01"), o("refunded", "2026-12-01")], [true, false, false, false, false]);
});
