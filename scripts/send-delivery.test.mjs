// ทดสอบการส่งข้อความออก: timeout/retry · บันทึกส่งไม่สำเร็จ + ส่งอีกครั้ง · รูปโปรไฟล์ · ใช้ข้อมูลจำลองทั้งหมด: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

process.env.META_PAGE_ACCESS_TOKEN ??= "meta-token";
const { reset } = await import(fake("ai"));
const { nextTime, resetDb, setClock, state } = await import(fake("admin"));
const { fetchWithRetry, SendTimeoutError } = await import("../src/lib/channels/http.ts");
const { lineSendMessages, resetLineQuotaBackoff } = await import("../src/lib/channels/line.ts");
const { LineQuotaError } = await import("../src/lib/channels/line-log.ts");
const { metaSend } = await import("../src/lib/channels/meta.ts");
const { failedSends } = await import("../src/lib/send-log.ts");
const { avatarNeedsRefresh, isStoredAvatar, AVATAR_MAX_AGE_MS } = await import("../src/lib/avatar-store.ts");
const sendRoute = await import("../src/app/api/conversations/[id]/send/route.ts");
const retryRoute = await import("../src/app/api/send-log/[id]/retry/route.ts");

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const noSleep = async () => {};
const json = (status, body = {}) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  reset();
  resetLineQuotaBackoff();
  setClock(new Date().toISOString()); // ป้ายส่งไม่สำเร็จแสดงย้อนหลัง 3 วันจากตอนนี้
  resetDb({
    settings: [{ key: "ai_mode", value: "off" }],
    channels: [{ id: "line", type: "line", ai_mode: null, enabled: true, created_at: nextTime() }],
    contacts: [{ id: "ct1", channel_id: "line", external_id: "U1", language: "th", display_name: "ลูกค้า" }],
    conversations: [{ id: "c1", contact_id: "ct1", channel_id: "line", status: "open", archived: false, sensitive: false, created_at: nextTime() }],
    line_sends: [], send_log: [], suggestions: [], reply_examples: [], bookings: [], tags: [], tag_rules: [], tag_events: [],
    staff: [{ id: "admin", role: "admin", active: true, display_name: "A" }],
  });
  state.currentUser = { id: "admin", email: "a@test" };
});
const post = (body) => new Request("https://a.test/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
const ctx = (id) => ({ params: Promise.resolve({ id }) });

// ---------- fetchWithRetry ----------
test("ลองซ้ำเมื่อปลายทางล้มชั่วคราว แล้วสำเร็จ", async () => {
  let n = 0;
  globalThis.fetch = async () => (++n < 3 ? json(503) : json(200));
  const r = await fetchWithRetry("https://x.test", {}, { retryStatus: (s) => s >= 500, retryNetwork: () => true, sleep: noSleep });
  assert.equal(r.res.status, 200);
  assert.equal(r.attempts, 3);
});

test("ลองซ้ำไม่เกิน 2 ครั้ง · status ที่ไม่ให้ลองซ้ำคืนทันที", async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return json(503, { e: 1 }); };
  const r = await fetchWithRetry("https://x.test", {}, { retryStatus: () => true, retryNetwork: () => true, sleep: noSleep });
  assert.equal(n, 3);
  assert.equal(r.res.status, 503);
  assert.match(r.text, /"e":1/);
  n = 0;
  await fetchWithRetry("https://x.test", {}, { retryStatus: () => false, retryNetwork: () => true, sleep: noSleep });
  assert.equal(n, 1);
});

test("ปลายทางไม่ตอบ: หมดเวลาและแจ้งเป็นภาษาคน ไม่ค้าง", async () => {
  globalThis.fetch = (_u, init) => new Promise((_r, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  await assert.rejects(
    fetchWithRetry("https://x.test", {}, { timeoutMs: 30, retryStatus: () => false, retryNetwork: (timeout) => !timeout, sleep: noSleep }),
    (e) => e instanceof SendTimeoutError && /ไม่ตอบภายใน/.test(e.message),
  );
});

// ---------- LINE ----------
test("LINE push เจอ 429 (ส่งถี่) ลองซ้ำด้วย retry key เดิม · 409 = LINE รับไปแล้ว ถือว่าสำเร็จ", async () => {
  const keys = [];
  let n = 0;
  globalThis.fetch = async (_url, init) => {
    keys.push(init.headers["X-Line-Retry-Key"]);
    n++;
    return n === 1 ? json(429, { message: "Too many requests" }) : json(409, { message: "The retry key is already accepted" });
  };
  await lineSendMessages("U1", [{ type: "text", text: "hi" }], undefined, { kind: "chat", conversationId: "c1" });
  assert.equal(keys.length, 2);
  assert.ok(keys[0]);
  assert.equal(keys[0], keys[1], "retry key เดิมทุกครั้ง ลูกค้าไม่ได้ซ้ำ");
  assert.equal(state.tables.line_sends.at(-1).ok, true);
});

test("LINE โควตาเดือนหมด: ไม่ลองซ้ำ", async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return json(429, { message: "You have reached your monthly limit." }); };
  await assert.rejects(lineSendMessages("U1", [{ type: "text", text: "hi" }]), LineQuotaError);
  assert.equal(n, 1);
});

test("LINE reply ไม่ลองซ้ำ (token ใช้ได้ครั้งเดียว) ล้มแล้ว push แทน", async () => {
  const calls = [];
  globalThis.fetch = async (url) => { const k = String(url).endsWith("/reply") ? "reply" : "push"; calls.push(k); return k === "reply" ? json(500) : json(200); };
  await lineSendMessages("U1", [{ type: "text", text: "hi" }], "T1");
  assert.deepEqual(calls, ["reply", "push"]);
});

// ---------- Meta ----------
test("Meta 5xx ไม่ลองซ้ำ (อาจส่งถึงแล้ว) · 429 ลองซ้ำ", async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return json(500, { error: { message: "x" } }); };
  await assert.rejects(metaSend("facebook", "P1", "สวัสดี", { lastInboundAt: new Date(), senderType: "staff" }), /Meta send failed 500/);
  assert.equal(n, 1);
  n = 0;
  globalThis.fetch = async () => (++n === 1 ? json(429) : json(200, { message_id: "m1" }));
  assert.deepEqual(await metaSend("facebook", "P1", "สวัสดี", { lastInboundAt: new Date(), senderType: "staff" }), ["m1"]);
  assert.equal(n, 2);
});

test("Meta ข้อความยาวส่งได้บางส่วน: สาเหตุบอกว่าลูกค้าได้รับไปแล้วกี่ส่วน", async () => {
  let n = 0;
  globalThis.fetch = async () => (++n === 1 ? json(200, { message_id: "m1" }) : json(500));
  await assert.rejects(metaSend("instagram", "P1", "ก".repeat(1500), { lastInboundAt: new Date(), senderType: "staff" }), /ลูกค้าได้รับแล้ว 1 จาก \d+ ส่วน/);
});

// ---------- บันทึกส่งไม่สำเร็จ + ส่งอีกครั้ง ----------
test("ส่งไม่สำเร็จ: ไม่เข้า messages แต่บันทึก send_log พร้อมข้อความ+สาเหตุ แล้วกดส่งอีกครั้งได้", async () => {
  globalThis.fetch = async () => json(400, { message: "Failed to send messages" });
  const res = await sendRoute.POST(post({ text: "นัดพรุ่งนี้ 10 โมงค่ะ" }), ctx("c1"));
  assert.equal(res.status, 502);
  const j = await res.json();
  assert.equal(j.failed.body_th, "นัดพรุ่งนี้ 10 โมงค่ะ");
  assert.match(j.failed.error, /LINE push failed 400/);
  assert.equal(state.tables.messages.filter((m) => m.direction === "out").length, 0, "ลูกค้ายังไม่ได้รับ ไม่บันทึกเป็นข้อความ");
  assert.equal((await failedSends("c1")).length, 1);

  // ส่งอีกครั้ง: สำเร็จ → ข้อความเข้าแชท แถวเดิมเป็น resent ไม่แสดงแล้ว
  globalThis.fetch = async () => json(200);
  const again = await retryRoute.POST(post(), ctx(j.failed.id));
  assert.equal(again.status, 200);
  assert.equal(state.tables.messages.filter((m) => m.direction === "out").length, 1);
  assert.equal(state.tables.send_log.find((r) => r.id === j.failed.id).status, "resent");
  assert.equal((await failedSends("c1")).length, 0);
  // กดซ้ำ (อีกเครื่อง) ไม่ส่งซ้ำ
  assert.equal((await retryRoute.POST(post(), ctx(j.failed.id))).status, 409);
  assert.equal(state.tables.messages.filter((m) => m.direction === "out").length, 1);
});

test("ส่งอีกครั้งแล้วล้มอีก: แถวเดิม superseded มีแถว failed ใหม่แทน", async () => {
  globalThis.fetch = async () => json(400);
  const first = await (await sendRoute.POST(post({ text: "ทดสอบ" }), ctx("c1"))).json();
  const again = await retryRoute.POST(post(), ctx(first.failed.id));
  assert.equal(again.status, 502);
  const j = await again.json();
  assert.notEqual(j.failed.id, first.failed.id);
  assert.equal(state.tables.send_log.find((r) => r.id === first.failed.id).status, "superseded");
  assert.deepEqual((await failedSends("c1")).map((f) => f.id), [j.failed.id]);
});

test("ส่งสำเร็จ: บันทึก send_log ว่า sent ไม่เก็บตัวข้อความ", async () => {
  globalThis.fetch = async () => json(200);
  assert.equal((await sendRoute.POST(post({ text: "สวัสดีค่ะ" }), ctx("c1"))).status, 200);
  const row = state.tables.send_log.at(-1);
  assert.equal(row.status, "sent");
  assert.equal(row.channel, "line");
  assert.equal(row.body_th, null);
  assert.ok(row.message_id);
});

test("หน้าแชท: ปุ่มส่งไม่ค้างเมื่อเน็ตหลุด · มีป้ายส่งไม่สำเร็จ + ปุ่มส่งอีกครั้ง", () => {
  const inbox = readFileSync("src/app/(staff)/inbox/inbox-client.tsx", "utf8");
  assert.match(inbox, /finally \{\s*setSending\(false\);/);
  assert.match(inbox, /ส่งอีกครั้ง/);
  assert.match(inbox, /\/api\/send-log\/\$\{f\.id\}\/retry/);
});

// ---------- ความเร็ว ----------
test("เมนูซ้ายไม่ prefetch ทุกหน้า · badge ให้ฐานข้อมูลนับ", () => {
  assert.match(readFileSync("src/app/(staff)/nav-link.tsx", "utf8"), /useState\(false\)[\s\S]*prefetch=\{warm\}/, "โหลดล่วงหน้าเฉพาะเมนูที่ชี้/แตะ");
  const list = readFileSync("src/lib/inbox-list.ts", "utf8");
  assert.doesNotMatch(list, /select\("queue(, assigned_to)?"\)/, "ไม่ดึงแถวมานับในเครื่อง");
  assert.match(readFileSync("src/lib/push-store.ts", "utf8"), /count: "exact", head: true/);
});

// ---------- รูปโปรไฟล์ ----------
test("รูปโปรไฟล์: เก็บสำเนาแล้วไม่ดึงใหม่จนเกิน 7 วัน · URL ของแพลตฟอร์มต้องเก็บสำเนา", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  const stored = (age) => `https://p.supabase.co/storage/v1/object/public/avatars/ct1?v=${now - age}`;
  assert.equal(isStoredAvatar(stored(0)), true);
  assert.equal(avatarNeedsRefresh(stored(60_000), now), false);
  assert.equal(avatarNeedsRefresh(stored(AVATAR_MAX_AGE_MS), now), true);
  assert.equal(avatarNeedsRefresh("https://profile.line-scdn.net/abc", now), true);
  assert.equal(avatarNeedsRefresh(null, now), true);
  const card = readFileSync("src/app/(staff)/avatar-img.tsx", "utf8");
  assert.match(card, /loading="lazy"/);
  assert.match(card, /onError=/);
});

test("แปลไม่ทัน: ไม่ค้างจนเกือบนาที · ยังไม่ส่ง · เก็บข้อความไว้ให้กดส่งอีกครั้ง (ป้ายแดง)", async () => {
  const ai = await import(fake("ai"));
  state.tables.contacts[0].language = "en";
  let sent = 0;
  globalThis.fetch = async () => { sent++; return json(200, { sentMessages: [{ id: "m1" }] }); };
  ai.calls.failNext = Object.assign(new Error("Request timed out."), { name: "APIConnectionTimeoutError" });
  const res = await sendRoute.POST(post({ text: "พรุ่งนี้มาได้ค่ะ" }), ctx("c1"));
  assert.equal(res.status, 502);
  const j = await res.json();
  assert.match(j.error, /แปลไม่ทัน/);
  assert.equal(sent, 0, "ไม่ส่งข้อความที่ยังไม่ได้แปล");
  assert.equal(j.failed?.body_th ?? state.tables.send_log[0].body_th, "พรุ่งนี้มาได้ค่ะ");
  assert.equal(state.tables.send_log[0].status, "failed");
  // การแปลมีเวลาจำกัด (เดิมไม่จำกัด)
  const { SEND_TRANSLATE_TIMEOUT_MS } = await import("../src/lib/translate.ts");
  assert.ok(SEND_TRANSLATE_TIMEOUT_MS <= 15_000);
});
