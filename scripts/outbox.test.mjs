// บับเบิลขึ้นทันทีที่กดส่ง: ไม่ซ้ำ ไม่หาย ไม่ปนแชท ไม่ส่งซ้ำเอง · /send ใช้ id จากหน้าแชท: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { reset } = await import(fake("ai"));
const { nextTime, resetDb, setClock, state } = await import(fake("admin"));
const { Outbox, isUuid, mergeFailed, outboxOf, pendingOf } = await import("../src/lib/outbox.ts");
const { quotaBanner, quotaBannerHidden } = await import("../src/lib/line-usage-rules.ts");
const sendRoute = await import("../src/app/api/conversations/[id]/send/route.ts");

const draft = (text, x = {}) => ({ text, suggestionId: null, chosenIndex: null, skipTranslate: false, cancelBookingId: null, ...x });
const res = (status, body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
/** server จำลองที่ตอบเมื่อสั่ง · จบเทสต์แล้วตอบคำขอที่ค้างให้หมด (ไม่งั้นตัวจับเวลา 70 วิ ทำให้ npm test รอ) */
let hanging = [];
after(() => { const all = hanging; hanging = null; all.forEach((f) => f()); });
function manual() {
  const calls = [];
  const box = new Outbox((url, init) => new Promise((resolve, reject) => {
    const done = () => resolve(res(200, {}));
    if (!hanging) return done();
    hanging.push(done);
    calls.push({ url, body: JSON.parse(init.body), resolve, reject });
  }));
  return { box, calls };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const texts = (box, c, msgs = []) => pendingOf(box.items(), c, msgs).tail.map((x) => `${x.text}:${x.state}`);

test("กดส่ง: บับเบิลขึ้นทันที · INSERT id เดียวกันแทนที่ ไม่ขึ้นซ้ำ ไม่ว่ามาก่อนหรือหลังคำตอบ", async () => {
  const { box, calls } = manual();
  const p = box.send("c1", draft("สวัสดี"));
  assert.deepEqual(texts(box, "c1"), ["สวัสดี:sending"], "ขึ้นก่อน server ตอบ");
  await tick();
  const { messageId } = calls[0].body;
  assert.ok(isUuid(messageId));
  assert.deepEqual(texts(box, "c1", [{ id: messageId }]), [], "realtime มาก่อน");
  calls[0].resolve(res(200, { messageId, body: "สวัสดี" }));
  assert.equal((await p).kind, "sent");
  assert.deepEqual(texts(box, "c1"), ["สวัสดี:sent"], "realtime ยังไม่มา: ยังเห็น ✓ ส่งแล้ว");
  assert.deepEqual(texts(box, "c1", [{ id: messageId }]), []);
});

test("โหลดแชทใหม่ระหว่างส่ง: บับเบิลไม่หาย", async () => {
  const { box } = manual();
  box.send("c1", draft("ก"));
  assert.deepEqual(texts(box, "c1", []), ["ก:sending"]);
  assert.deepEqual(texts(box, "c1", [{ id: "old" }]), ["ก:sending"]);
});

test("ส่งหลายข้อความเร็ว ๆ: แต่ละข้อความส่งครั้งเดียว ตามลำดับ ข้อความถัดไปรอข้อความก่อน", async () => {
  const { box, calls } = manual();
  const all = ["1", "2", "3"].map((t) => box.send("c1", draft(t)));
  assert.deepEqual(texts(box, "c1"), ["1:sending", "2:sending", "3:sending"]);
  for (let i = 0; i < 3; i++) {
    await tick();
    assert.equal(calls.length, i + 1, "ยังไม่ส่งข้อความถัดไปจนข้อความก่อนจบ");
    calls[i].resolve(res(200, { body: calls[i].body.text }));
    await all[i];
  }
  assert.deepEqual(calls.map((c) => c.body.text), ["1", "2", "3"]);
  assert.equal(new Set(calls.map((c) => c.body.messageId)).size, 3);
});

test("รูป/ไฟล์ต่อคิวเดียวกับข้อความ · งานที่ล้มไม่ขวางงานถัดไป", async () => {
  const { box, calls } = manual();
  const order = [];
  const a = box.send("c1", draft("ข้อความ"));
  const b = box.inOrder("c1", async () => { order.push("รูป"); throw new Error("x"); }).catch(() => order.push("รูปล้ม"));
  await tick();
  assert.deepEqual(order, []);
  calls[0].resolve(res(200, {}));
  await a; await b;
  await box.inOrder("c1", async () => order.push("ถัดไป"));
  assert.deepEqual(order, ["รูป", "รูปล้ม", "ถัดไป"]);
});

test("สลับแชทระหว่างส่ง: ผลกลับเข้าแชทเดิม ไม่ปนแชทอื่น และแชทอื่นไม่ต้องรอ", async () => {
  const { box, calls } = manual();
  const a = box.send("A", draft("ถึง A"));
  const b = box.send("B", draft("ถึง B"));
  await tick();
  assert.equal(calls.length, 2, "คนละแชทส่งพร้อมกันได้");
  assert.deepEqual(texts(box, "A"), ["ถึง A:sending"]);
  assert.deepEqual(texts(box, "B"), ["ถึง B:sending"]);
  calls[0].resolve(res(403, { error: "sensitive_forbidden" }));
  calls[1].resolve(res(200, {}));
  assert.equal((await a).kind, "rejected");
  assert.equal((await b).kind, "sent");
  assert.deepEqual(box.takeReturned("B"), []);
  assert.equal(box.takeReturned("A")[0].draft.text, "ถึง A");
  assert.deepEqual(box.takeReturned("A"), [], "คืนครั้งเดียว");
});

test("ล้มเหลวและมี failed: เอาบับเบิลชั่วคราวออก ใช้บับเบิลแดง ไม่คืนลงช่องพิมพ์ (กันส่งซ้ำ)", async () => {
  const { box, calls } = manual();
  const p = box.send("c1", draft("x"));
  await tick();
  calls[0].resolve(res(429, { error: "ส่งไม่ได้: โควตา LINE เดือนนี้หมด", failed: { id: "f1", created_at: "2026-12-30T00:00:00Z" } }));
  const r = await p;
  assert.equal(r.kind, "failed");
  assert.deepEqual([box.items().length, box.takeReturned("c1").length], [0, 0]);
  assert.deepEqual(mergeFailed([r.failed], [r.failed]).length, 1, "โหลดแชทใหม่พร้อมกันไม่ขึ้นสองอัน");
});

test("ล้มเหลวแบบไม่มี failed (400/403/409): เอาบับเบิลออก คืนข้อความพร้อมสาเหตุ", async () => {
  for (const status of [400, 403, 409]) {
    const { box, calls } = manual();
    const p = box.send("c1", draft("เดิม", { chosenIndex: 1, cancelBookingId: "b1" }));
    await tick();
    calls[0].resolve(res(status, { error: "เหตุผล" }));
    assert.equal((await p).kind, "rejected");
    assert.equal(box.items().length, 0);
    const [back] = box.takeReturned("c1");
    assert.deepEqual([back.draft.text, back.draft.chosenIndex, back.draft.cancelBookingId, back.error], ["เดิม", 1, "b1", "เหตุผล"]);
  }
});

test("เน็ตหลุด / ถูกตัดกลางทาง / ปลายทางไม่ตอบ: ไม่แน่ใจ · ไม่ส่งซ้ำเอง ไม่คืนลงช่องพิมพ์", async () => {
  const cases = [
    (c) => c.reject(new TypeError("Failed to fetch")),
    (c) => c.resolve(res(504, "<html>timeout</html>")),
    (c) => c.resolve(res(502, { error: "LINE ไม่ตอบภายใน 15 วินาที", failed: null })),
    (c) => c.resolve(res(502, { error: "ส่งไม่ครบ (ลูกค้าได้รับแล้ว 1 จาก 2 ส่วน)", failed: null })),
  ];
  for (const end of cases) {
    const { box, calls } = manual();
    const p = box.send("c1", draft("x"));
    await tick();
    end(calls[0]);
    const r = await p;
    assert.equal(r.kind, "unsure");
    await tick();
    assert.equal(calls.length, 1, "ไม่ส่งซ้ำ");
    assert.equal(box.takeReturned("c1").length, 0);
    assert.equal(pendingOf(box.items(), "c1", []).unsure.length, 1);
    assert.equal(pendingOf(box.items(), "c1", [{ id: r.item.id }]).unsure.length, 0, "ที่จริงส่งถึง: ข้อความจริงเข้ามาแทน");
  }
});

test("คนละผู้ใช้ในแท็บเดียวกัน ไม่เห็นข้อความของคนก่อน", () => {
  const a = outboxOf("u1");
  assert.equal(outboxOf("u1"), a);
  assert.notEqual(outboxOf("u2"), a);
});

test("หน้าแชท: ล้างช่องพิมพ์ก่อนรอผล (กดรัวไม่ส่งซ้ำ) · ผลเทียบกับแชทที่กดส่ง", () => {
  const src = readFileSync("src/app/(staff)/inbox/inbox-client.tsx", "utf8");
  const fn = src.slice(src.indexOf("  async function send() {"), src.indexOf("  async function retryFailed("));
  assert.ok(fn.indexOf('draftRef.current = "";') < fn.indexOf("outbox.send("));
  assert.ok(fn.indexOf('setText("")') < fn.indexOf("await sent"));
  assert.match(fn, /selectedRef\.current === id/);
  assert.match(fn, /patchLocal\(id,/);
});

test("แถบโควตา LINE: ซ่อนในแชทช่องทางอื่น · ข้อความตามระดับ", () => {
  assert.deepEqual([null, "line", "facebook", "instagram", "web"].map(quotaBannerHidden), [false, false, true, true, true]);
  assert.equal(quotaBanner({ level: "warn", remaining: 1200 }).text, "โควตา LINE เดือนนี้เหลือ 1,200 ข้อความ");
  assert.match(quotaBanner({ level: "low", remaining: 9 }).text, /^โควตา LINE เดือนนี้เหลือ 9 ข้อความ — นัดอาจส่งไม่ได้ \(งดส่ง/);
  assert.match(quotaBanner({ level: "out", remaining: 0 }).text, /หมดแล้ว/);
});

// ---------- /send ----------
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
let sent;
beforeEach(() => {
  reset();
  setClock(new Date().toISOString());
  resetDb({
    settings: [{ key: "ai_mode", value: "off" }],
    channels: [{ id: "line", type: "line", ai_mode: null, enabled: true, created_at: nextTime() }],
    contacts: [{ id: "ct1", channel_id: "line", external_id: "U1", language: "th", display_name: "ลูกค้า" }],
    conversations: [{ id: "c1", contact_id: "ct1", channel_id: "line", status: "open", archived: false, sensitive: false, created_at: nextTime() }],
    line_sends: [], send_log: [], suggestions: [], reply_examples: [], bookings: [], tags: [], tag_rules: [], tag_events: [],
    staff: [{ id: "admin", role: "admin", active: true, display_name: "A" }, { id: "agent", role: "agent", active: true, display_name: "B" }],
  });
  state.currentUser = { id: "admin", email: "a@test" };
  sent = 0;
  globalThis.fetch = async (u) => { if (String(u).includes("api.line.me")) sent++; return res(200, {}); };
});
const ID = "0b8f6f0e-3c1d-4a52-9b77-1f2e3d4c5b6a";
const post = (body, id = "c1") => sendRoute.POST(new Request("https://a.test/x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const outs = () => state.tables.messages.filter((m) => m.direction === "out");

test("/send: ใช้ id จากหน้าแชทเป็น messages.id · คำขอเดิมมาซ้ำไม่ส่งซ้ำ · ไม่มี id (แท็บเก่า) ยังส่งได้", async () => {
  const r = await post({ text: "สวัสดี", messageId: ID });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).messageId, ID);
  assert.deepEqual(outs().map((m) => m.id), [ID]);
  assert.equal(state.tables.send_log.at(-1).message_id, ID);
  const again = await post({ text: "สวัสดี", messageId: ID });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).code, "duplicate");
  assert.equal(sent, 1);
  assert.equal((await post({ text: "แท็บเก่า" })).status, 200);
  assert.equal(sent, 2);
});

test("/send: id ผิดรูปแบบ ไม่ส่ง · สิทธิ์ตรวจครบก่อนส่ง · โหลดแชทไม่ได้ = ไม่ส่ง", async () => {
  for (const messageId of ["x", 5, "", `${ID}0`]) assert.equal((await post({ text: "ก", messageId })).status, 400);
  assert.equal((await post({ text: " ", messageId: ID })).status, 400);
  assert.equal((await post({ text: "ก", messageId: ID }, "nope")).status, 404);
  state.tables.conversations[0].sensitive = true;
  state.currentUser = { id: "agent", email: "b@test" };
  assert.equal((await post({ text: "ก", messageId: ID })).status, 403);
  state.currentUser = null;
  assert.equal((await post({ text: "ก", messageId: ID })).status, 401);
  state.currentUser = { id: "admin", email: "a@test" };
  state.tables.conversations[0].archived = true;
  assert.equal((await post({ text: "ก", messageId: ID })).status, 409);
  assert.equal(sent, 0);
  assert.equal(outs().length, 0);
});
