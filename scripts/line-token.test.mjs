// ID token ของ LIFF: ตรวจลายเซ็น ES256 เองด้วยกุญแจของ LINE · ไม่ผ่าน/ไม่รู้จัก → ถาม LINE · npm test
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

await import(fake("admin"));
const L = await import("../src/lib/lab-results-store.ts");

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256", use: "sig" };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (claims, kid = "k1", key = privateKey) => {
  const h = b64({ alg: "ES256", kid, typ: "JWT" }), p = b64(claims);
  return `${h}.${p}.${sign("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
};
const now = Date.parse("2027-01-01T00:00:00Z");
const good = { iss: "https://access.line.me", aud: "123", sub: "U1", exp: now / 1000 + 600 };

test("ตรวจเองได้: ลายเซ็นถูก ช่องถูก ยังไม่หมดอายุ · กุญแจดึงครั้งเดียว", async () => {
  let calls = 0;
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => { calls++; assert.match(String(url), /certs/); return new Response(JSON.stringify({ keys: [jwk] })); };
  try {
    assert.equal(await L.verifyLineIdTokenLocal(token(good), "123", now), "U1");
    assert.equal(await L.verifyLineIdTokenLocal(token(good), "123", now), "U1");
    assert.equal(calls, 1);
    assert.equal(await L.verifyLineIdTokenLocal(token({ ...good, aud: "999" }), "123", now), null);
    assert.equal(await L.verifyLineIdTokenLocal(token({ ...good, exp: now / 1000 - 1 }), "123", now), null);
    assert.equal(await L.verifyLineIdTokenLocal(token({ ...good, iss: "https://evil" }), "123", now), null);
    const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    assert.equal(await L.verifyLineIdTokenLocal(token(good, "k1", other), "123", now), null);
    const [h, , s] = token(good).split(".");
    assert.equal(await L.verifyLineIdTokenLocal(`${h}.${b64({ ...good, sub: "U2" })}.${s}`, "123", now), null);
    assert.equal(await L.verifyLineIdTokenLocal("a.b", "123", now), null);
  } finally { globalThis.fetch = real; }
});

test("ตรวจเองไม่ได้ → ถาม LINE แบบเดิม", async () => {
  process.env.LINE_LOGIN_CHANNEL_ID = "123";
  const real = globalThis.fetch;
  const hits = [];
  globalThis.fetch = async (url) => { hits.push(String(url)); return String(url).includes("verify") ? new Response(JSON.stringify({ sub: "U9" })) : new Response(JSON.stringify({ keys: [] })); };
  try {
    const h = b64({ alg: "HS256" }), p = b64(good);
    assert.equal(await L.verifyLineIdToken(`${h}.${p}.x`), "U9");
    assert.ok(hits.some((u) => u.includes("oauth2/v2.1/verify")));
  } finally { globalThis.fetch = real; }
});
