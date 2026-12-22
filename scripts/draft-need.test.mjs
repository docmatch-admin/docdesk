// เมื่อไรไม่ต้องให้ AI ร่าง: npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { calls, replies, reset } = await import(fake("ai"));
const { nextTime, resetDb, state } = await import(fake("admin"));
const { ensureSuggestions, generateSuggestions } = await import("../src/lib/suggest.ts");
const { isGreetingOnly, isStaffOnly } = await import("../src/lib/draft-need.ts");

const T0 = Date.parse("2026-12-23T03:00:00Z");
const at = (min) => new Date(T0 + min * 60_000).toISOString();
const inn = (id, body, min) => ({ id, conversation_id: "cv", direction: "in", sender_type: "customer", body, body_th: null, imported: false, created_at: at(min) });
const out = (id, body, min, sender_type = "staff") => ({ ...inn(id, body, min), direction: "out", sender_type });
function setup(messages) {
  resetDb({
    settings: [{ key: "ai_mode", value: "off" }],
    channels: [{ id: "ch", type: "line", ai_mode: null, enabled: true, created_at: nextTime() }],
    contacts: [{ id: "ct", channel_id: "ch", external_id: "U", language: "th" }],
    conversations: [{ id: "cv", contact_id: "ct", channel_id: "ch", status: "open", tags: [] }],
    messages,
  });
}
const open = (min) => ensureSuggestions("cv", T0 + min * 60_000);
beforeEach(() => { reset(); replies.next = { needs_human: false, options: [{ text: "ร่าง", source: "knowledge", ref_ids: [], confidence: 0.8 }] }; });

test("ทักทายอย่างเดียว: ตอบข้อความตายตัว ไม่เรียก AI", async () => {
  setup([inn("m", "สวัสดีค่ะ", 0)]);
  const r = await open(1);
  assert.match(r.options[0].text, /สอบถามเรื่องอะไร/);
  assert.deepEqual(calls, { chat: 0, embed: 0 });
  for (const t of ["สวัสดีค่ะ สอบถามหน่อยค่ะ", "Hello", "อยู่ไหมคะ 😊"]) assert.ok(isGreetingOnly(t), t);
  for (const t of ["สวัสดีค่ะ เปิดกี่โมงคะ", "ขอสอบถามราคาวัคซีน", "ได้ไหมคะ", "ค่ะ", "HIV"]) assert.ok(!isGreetingOnly(t), t);
});

test("เรื่องที่คนต้องตอบ: ไม่ร่าง แต่ขึ้นป้ายต้องให้คนตอบ", async () => {
  setup([inn("m", "ขอผลเลือดหน่อยค่ะ", 0)]);
  assert.equal((await open(1)).skipped, "staff_only");
  assert.equal(calls.chat, 0);
  assert.equal(state.tables.conversations[0].needs_human, true);
  for (const t of ["ขอยกเลิกนัดพรุ่งนี้ค่ะ", "ขอคุยกับเจ้าหน้าที่ค่ะ", "ผลตรวจออกหรือยังคะ", "บริการแย่มาก"]) assert.ok(isStaffOnly(t), t);
  for (const t of ["ผลตรวจกี่วันได้คะ", "ยกเลิกนัด แล้ววัคซีนราคาเท่าไหร่", "ขอดูผลเลือด ตอนนี้แน่นหน้าอก", "ตรวจเลือดราคาเท่าไหร่"]) assert.ok(!isStaffOnly(t), t);
});

test("เจ้าหน้าที่กำลังคุย ลูกค้าตอบสั้น: ไม่ร่าง · ถามใหม่ นัด อาการ หรือเจ้าหน้าที่เงียบไปนาน: ร่าง", async () => {
  const chat = (body, min = 3) => setup([inn("a", "ตรวจสุขภาพค่ะ", 0), out("b", "อายุเท่าไหร่คะ", 1), inn("c", body, min)]);
  chat("45 ปีค่ะ");
  assert.equal((await open(4)).skipped, "staff_chatting");
  assert.equal(calls.chat, 0);
  for (const [body, min] of [["แล้วต้องงดอาหารไหม", 3], ["ขอนัดพรุ่งนี้", 3], ["ตอนนี้มีไข้", 3], ["45 ปีค่ะ", 30]]) {
    chat(body, min);
    reset();
    await open(min + 1);
    assert.equal(calls.chat, 1, body);
  }
});

test("ค้างเกิน 3 วัน: ไม่ร่าง เว้นแต่เรื่องอาการ · กดแนะนำใหม่ร่างเสมอ", async () => {
  setup([inn("m", "วัคซีนราคาเท่าไหร่", 0)]);
  assert.equal((await open(4 * 1440)).skipped, "stale");
  assert.equal(calls.chat, 0);
  await generateSuggestions("cv", { force: true });
  assert.equal(calls.chat, 1);
  setup([inn("m", "เจ็บหน้าอกค่ะ", 0)]);
  await open(4 * 1440);
  assert.equal(calls.chat, 2);
});

test("โหมดที่ AI ตอบเอง: กฎเปิดแชทไม่ทำให้ลูกค้าไม่ได้คำตอบ", async () => {
  setup([inn("a", "ตรวจสุขภาพค่ะ", 0), out("b", "อายุเท่าไหร่คะ", 1), inn("c", "45 ปีค่ะ", 3)]);
  await generateSuggestions("cv", { now: T0 + 4 * 60_000 });
  assert.equal(calls.chat, 1);
});
