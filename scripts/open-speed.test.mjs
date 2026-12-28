import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(p, "utf8");
const inbox = read("src/app/(staff)/inbox/inbox-client.tsx");

test("เปิดแอป: รายการแชทมากับหน้า ไม่ขออีกรอบ · ไม่ await ที่ server", () => {
  assert.match(read("src/app/(staff)/inbox/page.tsx"), /first=\{firstList\(me\.id\)\}/);
  assert.match(inbox, /try \{ f = await sent; \}/);
  assert.doesNotMatch(inbox, /sent\.(catch|then)\(/, "promise จาก React ต่อ .catch() แล้วได้ undefined");
  assert.match(inbox, /usedFirst\.has\(f\.key\)/, "กดย้อนกลับต้องไม่ใช้รายการเก่า");
});

test("ยังไม่ได้รายการ: ไม่บอกว่าตอบครบแล้ว", () => {
  assert.match(inbox, /listReady && n === 0/);
});

test("หน้าแชทและ layout ไม่ดึงโค้ดฟอร์มนัด/แผงมัดจำมาตั้งแต่เปิด", () => {
  for (const f of ["inbox/appointments-block", "inbox/booking-card", "inbox/web-booking-card", "repeat-prompt"]) {
    assert.doesNotMatch(read(`src/app/(staff)/${f}.tsx`), /from "[^"]*appointment-(form|drawer)"/, f);
  }
  assert.doesNotMatch(inbox, /import \{ DepositDrawer/);
});
