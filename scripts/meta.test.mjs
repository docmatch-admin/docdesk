// ทดสอบ Facebook Messenger + Instagram: npm test
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import "./fakes/hooks.mjs";
const { MetaWindowError, metaMessagingType, parseMetaWebhook, splitForMeta, verifyMetaSignature } = await import("../src/lib/channels/meta.ts");

test("ตรวจลายเซ็น X-Hub-Signature-256", () => {
  process.env.META_APP_SECRET = "s3cret";
  const raw = JSON.stringify({ a: 1 });
  const sig = "sha256=" + crypto.createHmac("sha256", "s3cret").update(raw).digest("hex");
  assert.equal(verifyMetaSignature(raw, sig), true);
  assert.equal(verifyMetaSignature(raw + " ", sig), false);
  assert.equal(verifyMetaSignature(raw, null), false);
  assert.equal(verifyMetaSignature(raw, "sha1=abc"), false);
});

test("ไม่มี META_APP_SECRET ต้องไม่ผ่านลายเซ็น", () => {
  const saved = process.env.META_APP_SECRET;
  delete process.env.META_APP_SECRET;
  try {
    const raw = "{}";
    const sig = "sha256=" + crypto.createHmac("sha256", "").update(raw).digest("hex");
    assert.equal(verifyMetaSignature(raw, sig), false);
  } finally {
    if (saved !== undefined) process.env.META_APP_SECRET = saved;
  }
});

test("แปลง webhook ของ Messenger: ข้าม echo และแปลงไฟล์แนบเป็นข้อความแจ้ง", () => {
  const fb = parseMetaWebhook({ object: "page", entry: [{ id: "PAGE", messaging: [
    { sender: { id: "U1" }, recipient: { id: "PAGE" }, message: { mid: "m1", text: "สวัสดี" } },
    { sender: { id: "PAGE" }, recipient: { id: "U1" }, message: { mid: "m2", text: "echo", is_echo: true } },
    { sender: { id: "U2" }, recipient: { id: "PAGE" }, message: { mid: "m3", attachments: [{ type: "video" }] } },
    { sender: { id: "U3" }, recipient: { id: "PAGE" } },
  ] }] });
  assert.equal(fb.length, 2);
  assert.deepEqual(fb[0], { kind: "facebook", senderId: "U1", messageId: "m1", text: "สวัสดี", isText: true });
  assert.equal(fb[1].isText, false);
  assert.match(fb[1].text, /วิดีโอ/);
});

test("แปลง webhook รูปภาพ: เก็บลิงก์ไว้ดาวน์โหลด และหลายรูปได้ id ไม่ซ้ำ", () => {
  const [one, two, noUrl] = parseMetaWebhook({ object: "page", entry: [{ id: "PAGE", messaging: [
    { sender: { id: "U1" }, message: { mid: "m1", attachments: [
      { type: "image", payload: { url: "https://cdn.test/a.jpg" } },
      { type: "image", payload: { url: "https://cdn.test/b.jpg" } },
    ] } },
    { sender: { id: "U2" }, message: { mid: "m2", attachments: [{ type: "image" }] } },
  ] }] });
  assert.deepEqual(one, { kind: "facebook", senderId: "U1", messageId: "m1", text: "", isText: false, imageUrl: "https://cdn.test/a.jpg" });
  assert.equal(two.messageId, "m1:1");
  assert.equal(two.imageUrl, "https://cdn.test/b.jpg");
  assert.equal(noUrl.imageUrl, undefined);
  assert.match(noUrl.text, /รูปภาพ/);
});

test("แปลง webhook ของ Instagram และไม่รับ object อื่น", () => {
  const ig = parseMetaWebhook({ object: "instagram", entry: [{ id: "IGB", messaging: [
    { sender: { id: "IGSID" }, recipient: { id: "IGB" }, message: { mid: "x", text: "price?" } },
  ] }] });
  assert.equal(ig[0].kind, "instagram");
  assert.equal(parseMetaWebhook({ object: "whatsapp_business_account", entry: [] }).length, 0);
});

test("แบ่งข้อความยาวตามขีดจำกัดของแต่ละช่องทาง", () => {
  const thai = "ก".repeat(900); // 900 ตัวอักษร = 2700 bytes
  const igParts = splitForMeta("instagram", thai);
  assert.ok(igParts.every((p) => Buffer.byteLength(p) <= 1000));
  assert.equal(igParts.join(""), thai);
  assert.equal(splitForMeta("facebook", thai).length, 1);

  const words = Array.from({ length: 400 }, (_, i) => "word" + i).join(" ");
  const wordParts = splitForMeta("instagram", words);
  assert.ok(wordParts.every((p) => Buffer.byteLength(p) <= 1000));
  assert.equal(wordParts.join(" ").replace(/\s+/g, " "), words);
  assert.deepEqual(splitForMeta("facebook", "สั้นๆ"), ["สั้นๆ"]);
});

test("กติกาเวลา 24 ชม. / 7 วัน", () => {
  const H = 3_600_000, now = Date.now();
  assert.deepEqual(metaMessagingType(new Date(now - 2 * H), "ai", now), { messaging_type: "RESPONSE" });
  assert.deepEqual(metaMessagingType(new Date(now - 30 * H), "staff", now), { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" });
  assert.throws(() => metaMessagingType(new Date(now - 30 * H), "ai", now), MetaWindowError);
  assert.throws(() => metaMessagingType(new Date(now - 8 * 24 * H), "staff", now), MetaWindowError);
  assert.throws(() => metaMessagingType(null, "staff", now), MetaWindowError);
});

// ---- ชื่อลูกค้าเมื่อดึงโปรไฟล์ไม่ได้ ----
test("ดึงโปรไฟล์ไม่ได้: ใช้ชื่อ ลูกค้า Facebook ไม่ throw", async () => {
  const { getMetaProfile } = await import("../src/lib/channels/meta.ts");
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 10 } }), { status: 400 });
    assert.deepEqual(await getMetaProfile("facebook", "1"), { name: "ลูกค้า Facebook" });
    globalThis.fetch = async () => { throw new Error("network"); };
    assert.deepEqual(await getMetaProfile("facebook", "1"), { name: "ลูกค้า Facebook" });
    globalThis.fetch = async () => new Response(JSON.stringify({ first_name: "ก", last_name: "ข" }), { status: 200 });
    assert.equal((await getMetaProfile("facebook", "1")).name, "ก ข");
  } finally {
    globalThis.fetch = real;
  }
});
