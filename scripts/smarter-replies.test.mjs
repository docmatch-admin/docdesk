// AI ตอบฉลาดขึ้น: อ่านรูป แยกโควตาบทความ คัดคำตอบ ความยาวตามคำถาม และทดสอบย้อนหลัง: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { aiLog, calls, replies, reset } = await import(fake("ai"));
const { nextTime, resetDb, state } = await import(fake("admin"));
const { AUTO_SEND_MIN_CONFIDENCE, generateSuggestions } = await import("../src/lib/suggest.ts");
const { markConversationSensitive } = await import("../src/lib/sensitive-store.ts");
const { cleanReading, mayReadImages } = await import("../src/lib/chat-image-rules.ts");
const { isReusable, notReusableReason, starCandidates } = await import("../src/lib/example-quality.ts");
const { replyDepth } = await import("../src/lib/reply-depth.ts");
const { maskNames, reviewCandidates, reviewOne } = await import("../src/lib/reply-review.ts");

const IMAGE_PROMPT = /อ่านรูปที่ลูกค้าส่งให้คลินิก/;
const opt = (text, confidence = 0.9) => ({ text, source: "knowledge", ref_ids: [], confidence });
const kb = (id, category, title) => ({ id, category, title, content: `เนื้อหา ${title}`, updated_at: "2026-01-01T00:00:00Z", similarity: 0.6 });
const msg = (id, extra) => ({ id, conversation_id: "cv", direction: "in", sender_type: "customer", body: "", body_th: null, imported: false, created_at: nextTime(), ...extra });
const image = (id) => msg(id, { media_type: "image", media_path: `p/${id}.jpg` });
const clock = () => Date.parse(state.tables.messages.at(-1).created_at) + 1000;
const reads = () => aiLog.prompts.filter((p) => IMAGE_PROMPT.test(p.system)).length;
const draft = () => aiLog.prompts.filter((p) => !IMAGE_PROMPT.test(p.system)).at(-1);

function setup(messages, conv = {}) {
  resetDb({
    settings: [{ key: "ai_mode", value: "assist" }],
    channels: [{ id: "ch", type: "web", ai_mode: null, enabled: true, created_at: nextTime() }],
    contacts: [{ id: "ct", channel_id: "ch", external_id: "U", display_name: "สมชาย ใจดี", language: "th" }],
    conversations: [{ id: "cv", contact_id: "ct", channel_id: "ch", status: "open", tags: [], ...conv }],
    messages,
  });
  state.files["chat-media"] = new Map(messages.filter((m) => m.media_path).map((m) => [m.media_path, { data: Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }]));
}
beforeEach(() => {
  reset();
  replies.next = { needs_human: false, options: [opt("ตรวจได้ค่ะ")] };
  aiLog.byPrompt = [[IMAGE_PROMPT, { kind: "test_list", content: "HBsAg\nLipid profile\nโทร 0812345678" }]];
});

// ---- รูป ----
test("รูปรายการตรวจ + ถามราคา: อ่านรูป ส่งรายการให้ AI ตัดเบอร์โทร และไม่ส่งเอง", async () => {
  setup([image("i1"), msg("m1", { body: "ตามลิสนี้ราคาเท่าไหร่คะ" })]);
  const r = await generateSuggestions("cv", { now: clock() });
  assert.equal(reads(), 1);
  assert.match(draft().user, /## รูปที่ลูกค้าส่ง\nรูปที่ 1 รายการตรวจ:\nHBsAg\nLipid profile/);
  assert.doesNotMatch(draft().user, /0812345678/);
  assert.ok(r.options[0].confidence < AUTO_SEND_MIN_CONFIDENCE);
  assert.match(r.options[0].note, /ตรวจกับรูปจริงก่อนส่ง/);
});

test("อ่านรูปละครั้งเดียว ครั้งต่อไปใช้ผลที่เก็บไว้", async () => {
  setup([image("i1"), msg("m1", { body: "ตามลิสนี้ราคาเท่าไหร่คะ" })]);
  await generateSuggestions("cv", { force: true, now: clock() });
  await generateSuggestions("cv", { force: true, now: clock() });
  assert.equal(reads(), 1);
});

for (const [name, body, conv] of [
  ["แชทลับ", "ตามลิสนี้ราคาเท่าไหร่คะ", { sensitive: true }],
  ["ข้อความตรงคำลับ", "ตรวจ HIV ตามรูปราคาเท่าไหร่", {}],
  ["ผลแล็บ", "ผลเลือดในรูป ค่าปกติเท่าไหร่คะ", {}],
  ["รูปอาการ", "มีผื่นแบบนี้ ตรวจได้ไหม", {}],
  ["ไม่มีเหตุให้อ่าน", "คลินิกอยู่ติดถนนใหญ่ใช่ไหมคะ", {}],
]) {
  test(`ไม่ส่งรูปให้ AI: ${name}`, async () => {
    setup([image("i1"), msg("m1", { body })], conv);
    await generateSuggestions("cv", { now: clock() });
    assert.equal(reads(), 0);
    assert.doesNotMatch(draft().user, /## รูปที่ลูกค้าส่ง/);
  });
}

test("เจ้าหน้าที่กดแนะนำใหม่ก็ข้ามข้อห้ามผลแล็บ/อาการไม่ได้", () => {
  assert.equal(mayReadImages("ผลเลือดเป็นยังไงคะ", true), false);
  assert.equal(mayReadImages("คันมากค่ะ", true), false);
  assert.equal(mayReadImages("อยู่ไหมคะ", true), true);
  assert.equal(mayReadImages("ตรวจค่าไตราคาเท่าไหร่"), true);
});

test("ชนิดที่ห้ามเก็บเนื้อหา: ทิ้งข้อความแม้ AI ส่งมา", () => {
  for (const kind of ["lab_result", "id_document", "body_photo", "slip", "other", "มั่ว"]) assert.equal(cleanReading({ kind, content: "ลับ" }).content, "");
});

test("รูปอ่านไม่สำเร็จ: ยังร่างคำตอบได้", async () => {
  setup([image("i1"), msg("m1", { body: "ตามลิสนี้ราคาเท่าไหร่คะ" })]);
  state.files["chat-media"].clear();
  const r = await generateSuggestions("cv", { now: clock() });
  assert.equal(r.options[0].text, "ตรวจได้ค่ะ");
});

test("ส่งมาแต่รูป: ไม่อ่านเอง กดแนะนำใหม่จึงอ่าน · รูปร่างกายให้คนตอบ", async () => {
  setup([image("i1")]);
  assert.equal((await generateSuggestions("cv", { now: clock() })).skipped, "no_reply_needed");
  assert.equal(reads(), 0);
  assert.equal((await generateSuggestions("cv", { force: true, now: clock() })).options.length, 1);
  aiLog.byPrompt = [[IMAGE_PROMPT, { kind: "body_photo", content: "" }]];
  setup([image("i2")]);
  const r = await generateSuggestions("cv", { force: true, now: clock() });
  assert.deepEqual([r.options.length, r.needs_human], [0, true]);
});

test("ติดแชทลับ: ลบข้อความที่อ่านจากรูป", async () => {
  setup([image("i1"), msg("m1", { body: "ตามลิสนี้ราคาเท่าไหร่คะ" })]);
  await generateSuggestions("cv", { now: clock() });
  assert.equal(state.tables.message_image_readings.length, 1);
  await markConversationSensitive("cv", "ทดสอบ");
  assert.equal(state.tables.message_image_readings.length, 0);
});

// ---- การค้น ----
test("บทความไม่เบียดข้อมูลบริการ แม้ยังไม่รัน migration", async () => {
  setup([msg("m1", { body: "มีตรวจอะไรบ้างคะ" })]);
  state.matchKnowledge = [...Array.from({ length: 10 }, (_, i) => kb(`a${i}`, "บทความเว็บไซต์", `บทความ${i}`)), kb("s1", "บริการ", "บริการจริง")];
  await generateSuggestions("cv", { now: clock() });
  assert.match(draft().user, /บริการจริง/);
  assert.equal((draft().user.match(/\(บทความเว็บไซต์\)/g) ?? []).length, 2);
});

test("migration: ร่างแนวทางที่แพทย์ยังไม่อนุมัติไม่ถูกค้น · ตารางรูปอ่านได้เฉพาะ server", () => {
  const sql = readFileSync("supabase/migrations/095_smarter_replies.sql", "utf8");
  assert.match(sql, /k\.active and k\.review_status = 'approved'/);
  assert.match(sql, /alter table message_image_readings enable row level security/);
  assert.match(sql, /revoke all on message_image_readings from anon, authenticated/);
  assert.doesNotMatch(sql, /drop table|delete from|truncate/i);
});

// ---- คัดคำตอบ ----
test("คัดคำตอบที่ใช้ซ้ำไม่ได้ แต่คำตอบติดดาวผ่านเสมอ", () => {
  const bad = [
    ["ราคาเท่าไหร่", "ได้ค่ะ"], ["ราคาเท่าไหร่", "รอสักครู่นะคะ เดี๋ยวเช็คให้ค่ะ"], ["นัดได้ไหม", "นัดวันที่ 24/12/69 เรียบร้อยค่ะ"],
    ["เปิดไหม", "พรุ่งนี้คลินิกหยุดค่ะ"], ["ขอเบอร์", "ติดต่อ [เบอร์โทร] ได้เลยค่ะ"], ["ค่ะ", "คลินิกอยู่ปากซอยประชาอุทิศ 49 ค่ะ"],
  ];
  for (const [question, answer] of bad) {
    assert.ok(notReusableReason({ question, answer }), answer);
    assert.ok(isReusable({ question, answer, starred: true }));
  }
  assert.equal(notReusableReason({ question: "ต้องงดอาหารไหม", answer: "งดน้ำงดอาหาร 8 ชั่วโมงก่อนเจาะเลือดค่ะ" }), null);
});

test("เสนอติดดาว: เรื่องละ 1 คำตอบ เรียงตามที่ถูกถามซ้ำ ไม่เอาที่มีราคา ชื่อ หรือเรื่องที่มีดาวแล้ว", () => {
  const ex = (id, answer, extra = {}) => ({ id, question: "ต้องเตรียมตัวไหม", answer, starred: false, active: true, use_count: 0, created_at: "2026-12-01", ...extra });
  const picked = starCandidates([
    ex("a", "งดอาหาร 8 ชั่วโมงก่อนมาค่ะ"), ex("b", "งดอาหารก่อนมาตรวจค่ะ", { use_count: 3 }), ex("c", "มีที่จอดรถหน้าคลินิกค่ะ"),
    ex("d", "เข็มละ 390 บาทค่ะ"), ex("e", "เรียนคุณสมหญิง มาได้เลยค่ะ"), ex("f", "ใช้บัตรประชาชนใบเดียวค่ะ"), ex("g", "ใช้บัตรประชาชนตัวจริงค่ะ", { starred: true }),
  ], [["a", 2, "1"], ["b", 2, "1"], ["c", 5, "2"], ["d", 9, "3"], ["e", 9, "4"], ["f", 4, "5"], ["g", 4, "5"]].map(([id, repeats, group_id]) => ({ id, repeats, group_id })));
  assert.deepEqual(picked.map((p) => p.id), ["c", "b"]);
});

// ---- ความยาว ----
test("ความยาวตามคำถาม", () => {
  assert.equal(replyDepth("เปิดกี่โมงคะ", false), "short");
  assert.equal(replyDepth("วัคซีนราคาเท่าไหร่คะ ต้องนัดไหมคะ", false), "detailed");
  assert.equal(replyDepth("แพ็กเกจ A กับ B ต่างกันยังไง", false), "detailed");
  assert.equal(replyDepth("ราคาเท่าไหร่", true), "detailed");
});

test("ถามหลายเรื่อง: พรอมต์ให้ตอบครบ และคำตอบ 300 ตัวอักษรไม่ถูกลดความมั่นใจ", async () => {
  setup([msg("m1", { body: "ตรวจอะไรได้บ้างคะ\nต้องนัดก่อนไหมคะ" })]);
  replies.next = { needs_human: false, options: [opt("ก".repeat(300))] };
  const r = await generateSuggestions("cv", { now: clock() });
  assert.match(draft().system, /ตอบให้ครบทุกเรื่อง/);
  assert.equal(r.options[0].confidence, 0.9);
});

// ---- ทดสอบย้อนหลัง ----
test("ทดสอบย้อนหลัง: เห็นถึงเวลาคำถาม ไม่บันทึกอะไร ลบชื่อ ไม่เห็นเฉลย", async () => {
  setup([
    msg("m1", { body: "สมชาย ใจดี ขอถามว่าต้องงดอาหารไหม" }),
    msg("o1", { direction: "out", sender_type: "staff", body: "คุณสมชาย งดอาหาร 8 ชั่วโมงค่ะ" }),
    msg("m2", { body: "ข้อความทีหลัง" }),
  ]);
  const at = state.tables.messages[0].created_at;
  state.tables.suggestions = [{ id: "s1", conversation_id: "cv", trigger_message_id: "m1", options: [opt("คำตอบเดิม")], created_at: at }];
  state.matchExamples = [{ id: "e1", question: "งดอาหารไหม", answer: "เฉลยจากอนาคตนะคะ", starred: false, use_count: 0, created_at: state.tables.messages[1].created_at, similarity: 0.99 }];
  replies.next = { needs_human: true, sensitive: true, suggested_tags: [], options: [opt("คำตอบใหม่ค่ะ")] };
  const before = JSON.stringify(state.tables.conversations);
  assert.deepEqual(await reviewCandidates(Date.parse(at)), ["s1"]);
  const r = await reviewOne("s1");
  assert.equal(r.before, "คำตอบเดิม");
  assert.match(r.question, /^\[ชื่อ\]/);
  assert.equal(r.staff, "คุณ[ชื่อ] งดอาหาร 8 ชั่วโมงค่ะ");
  assert.doesNotMatch(draft().user, /ข้อความทีหลัง|เฉลยจากอนาคต/);
  assert.equal(state.tables.suggestions.length, 1);
  assert.equal(JSON.stringify(state.tables.conversations), before);
});

test("ทดสอบย้อนหลัง: ไม่ใช้แชทลับ", async () => {
  setup([msg("m1", { body: "ถามหน่อย" })], { sensitive: true });
  state.tables.suggestions = [{ id: "s1", conversation_id: "cv", trigger_message_id: "m1", options: [opt("x")], created_at: nextTime() }];
  assert.deepEqual(await reviewCandidates(clock()), []);
  assert.equal(await reviewOne("s1"), null);
  assert.equal(maskNames("Al มา", ["Al"]), "Al มา");
});
