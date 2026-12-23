// สอน AI ด้วยการพิมพ์คุย: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { aiLog, calls, replies, reset } = await import(fake("ai"));
const { resetDb, state } = await import(fake("admin"));
const { checkProposal, expiryIso, hasPrice, isMedical, TEACH_ERRORS } = await import("../src/lib/teach-rules.ts");
const { expireKnowledge, listTeachings, proposeTeaching, revertTeaching, saveTeaching } = await import("../src/lib/teach-store.ts");
const { answerAsCustomer } = await import("../src/lib/suggest.ts");
const { GET, POST } = await import("../src/app/api/knowledge/teach/route.ts");

const NOW = Date.parse("2026-12-23T04:00:00Z");
const T = "2026-12-01T00:00:00.000Z";
const item = (id, extra = {}) => ({ id, category: "ข้อมูลคลินิก", title: "ที่จอดรถ", content: "จอดหน้าคลินิก", source: "manual", active: true, review_status: "approved", expires_at: null, updated_at: T, ...extra });
const fact = (extra = {}) => ({ kind: "fact", category: "ข้อมูลคลินิก", title: "ที่จอดรถ", content: "จอดหลังคลินิกได้", expires_on: null, medical: false, target: null, notes: [], ...extra });
const target = (k) => ({ id: k.id, title: k.title, content: k.content, updated_at: k.updated_at });
const kb = () => state.tables.knowledge_items;
beforeEach(() => {
  reset();
  resetDb({
    knowledge_items: [item("k1"), item("web", { source: "website", category: "วัคซีน", title: "วัคซีน HPV", content: "มี 3 เข็ม" }), item("guide", { category: "แนวทางซักอาการ", title: "ไข้" })],
    reply_examples: [], ai_teachings: [], staff: [{ id: "a1", display_name: "แอดมิน", role: "admin", active: true }, { id: "g1", display_name: "พนักงาน", role: "agent", active: true }],
  });
  state.matchKnowledge = kb();
});
const reply = (...items) => { replies.next = { reply: "ตรวจแล้วกดบันทึกได้เลยค่ะ", items }; };

test("เสนออย่างเดียว ไม่บันทึกเอง และเทียบของเดิมให้เห็น", async () => {
  reply(fact({ target_id: "k1" }));
  const before = JSON.stringify(state.tables);
  const r = await proposeTeaching("ย้ายที่จอดรถไปหลังคลินิก", [], NOW);
  assert.equal(r.proposals[0].target.content, "จอดหน้าคลินิก");
  assert.equal(JSON.stringify(state.tables), before);
  assert.doesNotMatch(calls.lastPrompt, /\[guide\]/);
});

test("ราคา: เตือนให้แก้ที่เว็บ ไม่เรียก AI และบันทึกตรงก็ไม่ได้", async () => {
  const r = await proposeTeaching("วัคซีน HPV เหลือ 5,900 บาท", [], NOW);
  assert.deepEqual([r.reply, r.proposals.length, calls.chat], [TEACH_ERRORS.price, 0, 0]);
  assert.equal((await saveTeaching(fact({ content: "เข็มละ 390 บาท" }), "a1", NOW)).error, TEACH_ERRORS.price);
  assert.ok(!hasPrice("ถามราคาให้ตอบ 2 ตัวเลือก") && hasPrice("ราคาใหม่ 500"));
  assert.ok(!hasPrice("เข็มละ 390 บาท ต้องนัด", "เข็มละ 390 บาท") && hasPrice("เข็มละ 400 บาท", "เข็มละ 390 บาท"));
});

test("ราคาเดิมปลอมจากหน้าเว็บไม่ได้: ใช้เนื้อหาในฐานข้อมูล", async () => {
  const r = await saveTeaching(fact({ content: "ค่าจอด 50 บาท", target: { ...target(kb()[0]), content: "50 บาท" } }), "a1", NOW);
  assert.equal(r.error, TEACH_ERRORS.price);
});

test("เรื่องอาการหรือยา: เป็นร่างเสมอ ไม่แก้แนวทางเดิม แม้หน้าเว็บส่งมาว่าไม่ใช่", async () => {
  const r = await saveTeaching(fact({ title: "ปวดหัว", content: "ให้กินยาพาราเซตามอล 500 mg", target: target(kb()[0]) }), "a1", NOW);
  assert.deepEqual([r.ok, r.draft], [true, true]);
  const row = kb().at(-1);
  assert.deepEqual([row.category, row.review_status, kb()[0].content], ["แนวทางซักอาการ", "draft", "จอดหน้าคลินิก"]);
  const ex = checkProposal({ kind: "example", title: "ไข้สูงทำไงดี", content: "เช็ดตัวค่ะ" }, NOW);
  assert.deepEqual([ex.proposal.kind, ex.proposal.medical], ["fact", true]);
  for (const t of ["จอดรถได้ 5 คัน", "ผู้ป่วยใหม่นำบัตรประชาชนมา", "มีวัคซีนไข้เลือดออก", "ตรวจเอชไอวีได้"]) assert.ok(!isMedical(t), t);
});

test("เรื่องชั่วคราว: หมดอายุสิ้นวันไทย ไม่ทับของเดิม และเตือนเรื่องปิดรับนัด", async () => {
  const c = checkProposal(fact({ title: "วันหยุดปีใหม่", content: "คลินิกหยุด 31/12/69–2/1/70", expires_on: "2027-01-02", target: target(kb()[0]) }), NOW);
  assert.equal(c.proposal.target, null);
  assert.match(c.proposal.notes.join(), /วันหยุดพิเศษ/);
  assert.equal(expiryIso("2027-01-02"), "2027-01-02T17:00:00.000Z");
  await saveTeaching(c.proposal, "a1", NOW);
  assert.equal(await expireKnowledge(Date.parse("2027-01-02T16:59:00Z")), 0);
  assert.equal(await expireKnowledge(Date.parse("2027-01-02T17:00:00Z")), 1);
  assert.deepEqual([kb().at(-1).active, kb()[0].active], [false, true]);
  for (const d of ["2026-12-22", "2026-02-31", "31/12/69", "2030-01-01"]) assert.equal(checkProposal(fact({ expires_on: d }), NOW).error, TEACH_ERRORS.expired, d);
});

test("แก้ของเดิมแล้วย้อนกลับได้", async () => {
  const r = await saveTeaching(fact({ target: target(kb()[0]) }), "a1", NOW);
  assert.equal(kb()[0].content, "จอดหลังคลินิกได้");
  assert.equal(kb().length, 3);
  assert.equal((await revertTeaching(r.id, "a1", NOW + 1000)).ok, true);
  assert.equal(kb()[0].content, "จอดหน้าคลินิก");
  assert.equal((await revertTeaching(r.id, "a1", NOW + 2000)).status, 409);
});

test("มีคนแก้ระหว่างนั้น: ไม่ทับ ทั้งตอนบันทึกและย้อนกลับ", async () => {
  const stale = target(kb()[0]);
  const r = await saveTeaching(fact({ target: stale }), "a1", NOW);
  assert.equal((await saveTeaching(fact({ content: "อีกแบบ", target: stale }), "a1", NOW + 1)).status, 409);
  Object.assign(kb()[0], { content: "คนอื่นแก้", updated_at: new Date(NOW + 5000).toISOString() });
  assert.equal((await revertTeaching(r.id, "a1", NOW + 9000)).status, 409);
  assert.equal(kb()[0].content, "คนอื่นแก้");
});

test("ข้อมูลจากเว็บและแนวทางแพทย์แก้จากที่นี่ไม่ได้", async () => {
  reply(fact({ target_id: "web", content: "มี 2 เข็ม" }));
  const r = await proposeTeaching("HPV ฉีด 2 เข็ม", [], NOW);
  assert.equal(r.proposals[0].target, null);
  assert.match(r.proposals[0].notes.join(), /หลังบ้านเว็บ/);
  for (const k of [kb()[1], kb()[2]]) assert.equal((await saveTeaching(fact({ target: target(k) }), "a1", NOW)).status, 409);
});

test("แก้คำตอบผิด: เป็นคำตอบติดดาว ตัดเบอร์โทร ย้อนกลับ = ปิดใช้", async () => {
  const r = await saveTeaching({ kind: "example", title: "มีที่จอดรถไหม", content: "มีค่ะ โทรถามได้ที่ 081-234-5678" }, "a1", NOW);
  const e = state.tables.reply_examples[0];
  assert.deepEqual([e.starred, e.question, e.answer], [true, "มีที่จอดรถไหม", "มีค่ะ โทรถามได้ที่ [เบอร์โทร]"]);
  await revertTeaching(r.id, "a1", NOW);
  assert.equal(state.tables.reply_examples[0].active, false);
});

test("ส่งบทสนทนาก่อนหน้าให้ AI และตัดเบอร์ก่อนส่ง", async () => {
  reply();
  await proposeTeaching("เมื่อกี้ตอบผิด โทร 0812345678", [{ role: "admin", text: "(ลองถามแบบลูกค้า) เปิดกี่โมง" }], NOW);
  assert.match(calls.lastPrompt, /เปิดกี่โมง/);
  assert.doesNotMatch(calls.lastPrompt, /0812345678/);
});

test("ลองถาม: ใช้ความรู้จริง ไม่บันทึกอะไร", async () => {
  replies.next = { needs_human: false, sensitive: true, options: [{ text: "จอดหน้าคลินิกค่ะ", source: "knowledge", ref_ids: [], confidence: 0.9 }] };
  state.tables.conversations = [];
  const r = await answerAsCustomer("จอดรถตรงไหนคะ");
  assert.equal(r.answer, "จอดหน้าคลินิกค่ะ");
  assert.match(aiLog.prompts.at(-1).user, /จอดหน้าคลินิก/);
  assert.deepEqual([state.tables.suggestions.length, state.tables.messages.length, state.tables.conversations.length], [0, 0, 0]);
});

test("เฉพาะแอดมิน และประวัติบอกว่าใครสอน", async () => {
  const post = (b) => POST(new Request("http://x/api", { method: "POST", body: JSON.stringify(b) }));
  state.currentUser = { id: "g1" };
  assert.equal((await post({ action: "save", proposal: fact() })).status, 403);
  assert.equal((await GET(new Request("http://x/api"))).status, 403);
  state.currentUser = { id: "a1" };
  assert.equal((await post({ action: "save", proposal: fact() })).status, 200);
  const l = await listTeachings();
  assert.deepEqual([l.items[0].by, l.items[0].title, l.items[0].edited], ["แอดมิน", "ที่จอดรถ", false]);
  assert.equal((await post({ action: "propose", text: "" })).status, 400);
  state.currentUser = null;
});

test("migration: ประวัติอ่านผ่าน server เท่านั้น และไม่ลบข้อมูล", () => {
  const sql = readFileSync("supabase/migrations/096_teach_ai.sql", "utf8");
  assert.match(sql, /alter table ai_teachings enable row level security/);
  assert.match(sql, /revoke all on ai_teachings from anon, authenticated/);
  assert.doesNotMatch(sql, /drop table|delete from|truncate/i);
});
