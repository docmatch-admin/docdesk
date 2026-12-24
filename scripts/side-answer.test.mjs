// จองพร้อมถามเรื่องอื่น และรายการที่ AI ยังตอบไม่ได้: npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { calls, replies, reset } = await import(fake("ai"));
const { nextTime, resetDb, state } = await import(fake("admin"));
const { AUTO_SEND_MIN_CONFIDENCE, generateSuggestions } = await import("../src/lib/suggest.ts");
const { asksBesidesBooking } = await import("../src/lib/booking-rules.ts");
const { dismissGap, isNoAnswer, listGaps } = await import("../src/lib/teach-gaps.ts");

const NOW = Date.parse("2026-12-23T03:00:00Z");
const HOURS = { tz: "Asia/Bangkok", days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ["08:00", "18:00"]])) };
const MAP = "https://maps.app.goo.gl/fvb85JBF6TnT6GGb9";
const kb = (id, category, title, content) => ({ id, category, title, content, source: "manual", active: true, review_status: "approved", updated_at: "2026-12-01T00:00:00Z", similarity: 0.7 });
const msg = (id, body, extra = {}) => ({ id, conversation_id: "cv", direction: "in", sender_type: "customer", body, body_th: null, imported: false, created_at: new Date(NOW - 60_000).toISOString(), ...extra });
function setup(body, extra = {}) {
  const items = [kb("k1", "ข้อมูลคลินิก", "ที่อยู่", `ประชาอุทิศ 49 ${MAP}`), kb("k2", "ตรวจสุขภาพ", "แพ็กเกจตรวจสุขภาพ ชุดเล็ก", "999 บาท")];
  resetDb({
    settings: [{ key: "ai_mode", value: "assist" }, { key: "business_hours", value: HOURS }],
    channels: [{ id: "ch", type: "line", ai_mode: null, enabled: true, created_at: nextTime() }],
    contacts: [{ id: "ct", channel_id: "ch", external_id: "U", display_name: "Sharon White", language: "th" }],
    conversations: [{ id: "cv", contact_id: "ct", channel_id: "ch", status: "open", tags: [], sensitive: false }],
    messages: [msg("m1", body)], knowledge_items: items, ...extra,
  });
  state.matchKnowledge = items;
}
const llm = (booking, side = "", conf = 0.9) => {
  replies.next = { needs_human: false, intent: "booking", booking: { service: "แพ็กเกจตรวจสุขภาพ ชุดเล็ก", date: null, time: null, ...booking }, side_answer: side, side_confidence: conf, options: [{ text: "ได้ค่ะ", source: "knowledge", ref_ids: [], confidence: 0.8 }] };
};
const first = async () => (await generateSuggestions("cv", { force: true, now: NOW })).options[0];
beforeEach(reset);

test("จอง + ขอแผนที่: ตอบแผนที่ก่อน แล้วถามเฉพาะเวลา", async () => {
  setup("จองตรวจสุขภาพชุดเล็ก วันที่ 24/12 ช่วงเช้า ขอที่อยู่ใน Google ได้ไหม");
  llm({ date: "2026-12-24" }, `แผนที่คลินิกค่ะ ${MAP}`);
  const o = await first();
  assert.ok(o.text.startsWith(`แผนที่คลินิกค่ะ ${MAP}\n`));
  assert.match(o.text, /วันพฤหัสบดีที่ 24 ธันวาคม สะดวกกี่โมงดีคะ$/);
  assert.equal(o.booking.action, "ask_datetime");
  assert.ok(o.confidence >= AUTO_SEND_MIN_CONFIDENCE);
});

test("ถามอย่างอื่นแต่ AI ไม่ได้ตอบ: เตือนและไม่ส่งเอง", async () => {
  setup("จองตรวจสุขภาพ ราคารวมเท่าไหร่");
  llm({});
  const o = await first();
  assert.match(o.note, /ถามเรื่องอื่นมาด้วย/);
  assert.ok(o.confidence < AUTO_SEND_MIN_CONFIDENCE);
});

test("ราคาแต่งขึ้นในคำตอบเรื่องอื่น: ตัวกันตัวเลขจับได้ แม้การจองผ่าน", async () => {
  setup("จองตรวจสุขภาพพรุ่งนี้ 10 โมง ราคารวมเท่าไหร่");
  llm({ date: "2026-12-24", time: "10:00" }, "ราคารวม 1,777 บาทค่ะ", 0.95);
  const o = await first();
  assert.equal(o.booking.action, "confirm");
  assert.ok(o.confidence < AUTO_SEND_MIN_CONFIDENCE);
  assert.match(o.note, /1,?777/);
});

test("จองอย่างเดียว: เหมือนเดิม · วันที่ปิดหรือผ่านแล้วถามใหม่ทั้งวันและเวลา", async () => {
  setup("ขอจองตรวจสุขภาพ");
  llm({});
  assert.deepEqual([(await first()).text, (await first()).confidence], ["ได้เลยค่ะ สะดวกมาวันไหน เวลากี่โมงดีคะ", 1]);
  llm({ date: "2026-12-01" });
  assert.equal((await first()).text, "ได้เลยค่ะ สะดวกมาวันไหน เวลากี่โมงดีคะ");
  llm({ time: "10:00" });
  assert.match((await first()).text, /เวลา 10:00 น\. สะดวกมาวันไหน/);
});

test("ช่องราคาในแบบฟอร์มจองไม่นับเป็นคำถาม", () => {
  assert.equal(asksBesidesBooking("บริการ: ชุดเล็ก\nราคา: ฿999\nวันที่ต้องการ: 24/12"), false);
  for (const t of ["ราคารวมเท่าไหร่", "ขอแผนที่หน่อย", "ต้องงดอาหารไหม"]) assert.ok(asksBesidesBooking(t), t);
});

// ---- AI ยังตอบไม่ได้ ----
const sug = (id, trigger, text) => ({ id, conversation_id: "cv", trigger_message_id: trigger, options: [{ text }], created_at: new Date(NOW - 50_000).toISOString() });
const CHECK = "เดี๋ยวให้เจ้าหน้าที่ตรวจสอบเรื่องที่จอดรถแล้วแจ้งกลับนะคะ";

test("รายการที่ตอบไม่ได้: มีคำตอบเจ้าหน้าที่จริง ลบชื่อ และเอาออกได้", async () => {
  setup("Sharon White ถามว่ามีที่จอดรถมั้ยคะ", { suggestions: [sug("s1", "m1", CHECK)] });
  state.tables.messages.push(msg("o1", "คุณ Sharon White จอดข้างคลินิกได้เลยค่ะ", { direction: "out", sender_type: "staff", created_at: new Date(NOW).toISOString() }));
  const [g] = await listGaps(NOW);
  assert.match(g.question, /ที่จอดรถมั้ย/);
  assert.match(g.staff, /จอดข้างคลินิกได้เลย/);
  assert.doesNotMatch(JSON.stringify(g), /Sharon|White/);
  await dismissGap("s1");
  assert.deepEqual(await listGaps(NOW), []);
  assert.equal(calls.chat, 0);
});

test("ไม่รวมแชทลับ เรื่องเฉพาะคน อาการ และข้อที่ตอบได้แล้ว", async () => {
  for (const q of ["ผลเลือดของผมออกหรือยัง", "มีไข้ควรทำไง", "ขอบคุณค่ะ"]) {
    setup(q, { suggestions: [sug("s1", "m1", CHECK)] });
    assert.deepEqual(await listGaps(NOW), [], q);
  }
  setup("มีที่จอดรถมั้ย", { suggestions: [sug("s1", "m1", "จอดข้างคลินิกได้ค่ะ")] });
  assert.deepEqual(await listGaps(NOW), []);
  setup("มีที่จอดรถมั้ย", { suggestions: [sug("s1", "m1", CHECK)] });
  state.tables.conversations[0].sensitive = true;
  assert.deepEqual(await listGaps(NOW), []);
  assert.ok(isNoAnswer("ขอให้เจ้าหน้าที่ตรวจสอบตารางคุณหมอแล้วแจ้งกลับนะคะ") && !isNoAnswer("เปิด 08:00 ค่ะ"));
});

test("เสนอติดดาว: ไม่เสนอคำทักทาย สติกเกอร์ และเรื่องจอง", async () => {
  const { starCandidates } = await import("../src/lib/example-quality.ts");
  const ex = ["สวัสดีครับ", "[ลูกค้าส่ง sticker — เปิดดูใน LINE OA]\nเปิดกี่โมง", "ขอจองตรวจเลือด", "บริการ: ชุดเล็ก\nวันที่ต้องการ: 24/12", "ตรวจเลือดต้องงดอาหารไหม"]
    .map((question, i) => ({ id: `e${i}`, question, answer: "งดอาหาร 8 ชั่วโมงก่อนเจาะเลือดค่ะ", starred: false, active: true, use_count: 1, created_at: "2026-12-01" }));
  const picked = starCandidates(ex, ex.map((e, i) => ({ id: e.id, repeats: 9, group_id: `g${i}` })));
  assert.deepEqual(picked.map((e) => e.id), ["e4"]);
});
