// e2e: บับเบิลตอนกดส่ง + ช่องพิมพ์ไม่ถูกบังบนมือถือ (component และ CSS จริงใน Chrome · network จำลอง): npm run test:e2e
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { bundle, chromeAvailable, openPage } from "./browser.mjs";
import { css, DATA, STUBS } from "./inbox-perf.mjs";

const SKIP = !chromeAvailable() && "ไม่พบ Chrome (ตั้ง CHROME_PATH)";
const SHOTS = process.env.E2E_SHOTS;
const ENTRY = `
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { InboxClient } from "@/app/(staff)/inbox/inbox-client";
import { QuotaBanner } from "@/app/(staff)/quota-banner";
const me = { id: "me", role: "admin" as const, displayName: "ฉัน", canViewSensitive: true, sensitiveAcked: true };
function App() {
  const [b, setB] = useState<string[]>([]);
  (window as any).__banners = setB;
  return <div className="staff-root">
    {b.includes("health") && <div className="health-banner">⚠️ ระบบผิดปกติ: ทดสอบข้อความยาวให้ขึ้นหลายบรรทัดบนมือถือจอแคบ เพื่อดูว่าช่องพิมพ์ไม่ถูกดันหลุดจอ</div>}
    <QuotaBanner />
    {b.includes("install") && <div className="install-banner"><span className="install-banner-text">ติดตั้ง DocDesk ลงหน้าจอ</span><span className="install-banner-actions"><button className="btn small">ติดตั้ง</button></span></div>}
    <div className="shell"><nav className="nav" /><main className="main"><InboxClient me={me} /></main></div>
    <nav className="mobile-tabbar"><a>แชท</a><a>นัด</a><a>เมนู</a></nav>
  </div>;
}
createRoot(document.getElementById("root")!).render(<App />);
`;
const MOCK = `
navigator.sendBeacon = () => true;
window.__latency = 20; window.__sends = []; window.__quota = window.__quota ?? null;
const base = window.fetch;
window.fetch = async (input, init) => {
  const p = new URL(String(input), "http://app.test").pathname;
  const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
  if (p === "/api/line/quota-state") return window.__quota ? J(window.__quota) : J({}, 500);
  const m = p.match(/conversations\\/(\\w+)\\/send$/);
  if (m) return new Promise((resolve, reject) => window.__sends.push({ conv: m[1], ...JSON.parse(init.body), ok: (x) => resolve(J(x ?? {})), err: (s, b) => resolve(J(b, s)), drop: () => reject(new TypeError("Failed to fetch")) }));
  if (/^\\/api\\/conversations\\/\\w+$/.test(p)) { const id = p.split("/").pop(); const r = await (await base(input, init)).json(); return J({ ...r, messages: window.__db.messages.filter((x) => x.conversation_id === id) }); }
  return base(input, init);
};
window.__db.conversations[1].channels = { type: "facebook", name: "FB", ai_mode: null };
window.__insert = (s) => { const row = { id: s.messageId, conversation_id: s.conv, direction: "out", sender_type: "staff", sender_id: "me", body: s.text, body_th: null, created_at: new Date().toISOString(), imported: false }; window.__db.messages.push(row); window.__emit("messages", "INSERT", row); };
window.__out = () => [...document.querySelectorAll(".messages .msg")].slice(-4).map((e) => e.querySelector(".bubble").innerText.trim() + "|" + e.querySelector(".meta").innerText.replace(/\\s+/g, " "));
window.__open = (name) => [...document.querySelectorAll(".q-row")].find((r) => [r, ...r.querySelectorAll("*")].some((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join("").trim() === name)).click();
`;
let code, page;
before(() => { if (!SKIP) code = bundle(ENTRY, { ...STUBS, "next/dynamic": `exports.__esModule = true; exports.default = () => () => null;` }); });
after(() => page?.close());

async function fresh({ width = 390, height = 844, quota = null } = {}) {
  page?.close();
  page = await openPage(`<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body>
<div id="root"></div><script>window.__latency = 20; window.__quota = ${JSON.stringify(quota)};\n${DATA}\n</script><script>${MOCK}</script><script>${code}</script></body></html>`, { width, height });
  await page.waitFor(`document.querySelectorAll(".q-row").length > 0`);
  await page.evaluate(`window.__open("ลูกค้า 0")`);
  await page.waitFor(`document.querySelectorAll(".msg").length >= 40`);
}
const type = (t) => page.type(".composer textarea", t);
const box = () => page.evaluate(`document.querySelector(".composer textarea").value`);
const out = () => page.evaluate(`window.__out()`);
const shot = async (name) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(`${SHOTS}/${name}.png`, Buffer.from((await page.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
};
const count = (t) => page.evaluate(`[...document.querySelectorAll(".messages .bubble")].filter((e) => e.innerText.trim() === ${JSON.stringify(t)}).length`);

test("กดรัว: บับเบิลเดียว ส่งครั้งเดียว ช่องว่างทันที → ✓ ส่งแล้ว · ของจริงเข้ามาแทน", { skip: SKIP }, async () => {
  await fresh();
  await type("กดรัว");
  await page.evaluate(`(() => { const b = document.querySelector(".m-send"); b.click(); b.click(); b.click(); })()`);
  await page.waitFor(`window.__sends.length === 1`);
  assert.equal(await box(), "");
  assert.match((await out()).at(-1), /^กดรัว\|.*กำลังส่ง…$/);
  await shot("390-sending");
  await type("ข้อความสอง");
  await page.click(".m-send");
  assert.equal(await page.evaluate(`window.__sends.length`), 1, "ข้อความสองรอข้อความแรก");
  await page.evaluate(`window.__insert(window.__sends[0])`);
  await page.waitFor(`window.__out().some((x) => /^กดรัว.*✓ ส่งแล้ว/.test(x))`);
  await page.evaluate(`window.__sends[0].ok({ messageId: window.__sends[0].messageId, body: "กดรัว" })`);
  await page.waitFor(`window.__sends.length === 2`);
  await page.evaluate(`window.__sends[1].ok({ messageId: window.__sends[1].messageId, body: "ข้อความสอง" })`);
  await page.waitFor(`/^ข้อความสอง.*✓ ส่งแล้ว/.test(window.__out().at(-1))`);
  await page.evaluate(`window.__insert(window.__sends[1])`);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual([await count("กดรัว"), await count("ข้อความสอง")], [1, 1]);
  assert.deepEqual((await out()).slice(-2).map((x) => x.split("|")[0]), ["กดรัว", "ข้อความสอง"]);
});

test("สลับแชทระหว่างส่ง: ไม่ปน · กลับมายังเห็น · 403 คืนลงช่องพิมพ์ของแชทเดิม", { skip: SKIP }, async () => {
  await fresh({ width: 1366 });
  await type("ของแชทศูนย์");
  await page.click(".foot-send");
  await page.waitFor(`window.__sends.length === 1`);
  await page.evaluate(`window.__open("ลูกค้า 1")`);
  await page.waitFor(`document.querySelectorAll(".msg").length === 0`);
  assert.equal(await count("ของแชทศูนย์"), 0);
  await page.evaluate(`window.__open("ลูกค้า 0")`);
  await page.waitFor(`document.querySelectorAll(".msg").length >= 41`);
  assert.match((await out()).at(-1), /^ของแชทศูนย์\|.*กำลังส่ง…$/);
  await page.evaluate(`window.__open("ลูกค้า 1")`);
  await page.waitFor(`document.querySelectorAll(".msg").length === 0`);
  await page.evaluate(`window.__sends[0].err(403, { error: "ไม่มีสิทธิ์" })`);
  await page.waitFor(`document.querySelector(".toast")?.innerText.includes("แชทก่อนหน้า")`);
  assert.equal(await box(), "", "ไม่ลงช่องพิมพ์ของแชทอื่น");
  await page.evaluate(`window.__open("ลูกค้า 0")`);
  await page.waitFor(`document.querySelector(".composer textarea").value === "ของแชทศูนย์"`);
  assert.match(await page.evaluate(`document.querySelector(".send-error").innerText`), /ไม่มีสิทธิ์/);
  await shot("1366-rejected");
});

test("ล้มเหลว: failed = บับเบิลแดง · 409 ตอนพิมพ์ใหม่แล้ว ไม่ทับ · เน็ตหลุด = ไม่แน่ใจ ไม่ส่งซ้ำ", { skip: SKIP }, async () => {
  await fresh();
  await type("แดง"); await page.click(".m-send"); await page.waitFor(`window.__sends.length === 1`);
  await page.evaluate(`window.__sends[0].err(502, { error: "LINE push failed 500", failed: { id: "f1", created_at: new Date().toISOString(), kind: "text", sender_type: "staff", error: "LINE push failed 500", body_th: "แดง" } })`);
  await page.waitFor(`!!document.querySelector(".send-failed .send-retry")`);
  assert.equal(await count("แดง"), 1);
  await type("ถูกปฏิเสธ"); await page.click(".m-send"); await page.waitFor(`window.__sends.length === 2`);
  await type("พิมพ์ใหม่");
  await page.evaluate(`window.__sends[1].err(409, { error: "เวลานัดนี้ใช้ไม่ได้แล้ว" })`);
  await page.waitFor(`document.querySelector(".send-error")?.innerText.includes("ถูกปฏิเสธ")`);
  assert.equal(await box(), "พิมพ์ใหม่");
  assert.equal(await count("ถูกปฏิเสธ"), 0);
  await page.click(".m-send"); await page.waitFor(`window.__sends.length === 3`);
  await page.evaluate(`window.__sends[2].drop()`);
  await page.waitFor(`window.__out().at(-1).includes("ไม่แน่ใจว่าส่งถึงหรือยัง")`);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await page.evaluate(`window.__sends.length`), 3);
  await shot("390-failures");
});

test("ช่องพิมพ์อยู่เหนือเมนูล่างเสมอ: มี/ไม่มีแถบเตือน และตอนคีย์บอร์ดขึ้น · โควตาซ่อนในแชท Facebook", { skip: SKIP }, async () => {
  const quota = { type: "limited", limit: 300, used: 250, remaining: 50, level: "warn", checkedAt: null };
  const geo = () => page.evaluate(`(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const c = r(".composer"), t = r(".mobile-tabbar"), h = r(".chat-head"), m = r(".messages"), a = document.querySelector(".chat-area");
    return { composer: Math.round(c.bottom), limit: Math.round(t && t.height ? t.top : window.innerHeight), head: Math.round(h.top), msgs: Math.round(m.height), scroll: a.scrollHeight - a.clientHeight, bannerH: Math.round(r(".shell").top) }; })()`);
  for (const q of [null, quota]) {
    await fresh({ quota: q });
    if (q) await page.waitFor(`!!document.querySelector(".quota-banner")`);
    for (const b of [[], ["health"], ["install"], ["health", "install"]]) {
      await page.evaluate(`window.__banners(${JSON.stringify(b)})`);
      await new Promise((r) => setTimeout(r, 80));
      const g = await geo(), name = `${q ? "quota+" : ""}${b.join("+") || "none"}`;
      assert.equal(g.composer, g.limit, `${name}: ช่องพิมพ์ชิดเหนือเมนูล่าง ${JSON.stringify(g)}`);
      assert.equal(g.head, g.bannerH, `${name}: หัวแชทต่อจากแถบ`);
      assert.ok(g.msgs > 60 && g.scroll <= 0, `${name}: ${JSON.stringify(g)}`);
      await shot(`390-${name}`);
    }
    // คีย์บอร์ดขึ้น: พื้นที่ที่เห็นเหลือ 480px
    await page.evaluate(`document.querySelector(".composer textarea").focus()`);
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 480, deviceScaleFactor: 1, mobile: false });
    await page.waitFor(`document.documentElement.hasAttribute("data-typing") && document.documentElement.style.getPropertyValue("--app-h") === "480px"`);
    await new Promise((r) => setTimeout(r, 150));
    const k = await geo();
    assert.deepEqual([k.composer, k.head], [480, 0], `คีย์บอร์ด: ${JSON.stringify(k)}`);
    await shot(`390-keyboard${q ? "-quota" : ""}`);
  }
  await fresh({ quota });
  await page.waitFor(`document.querySelector(".quota-banner")?.innerText.includes("โควตา LINE เดือนนี้เหลือ 50 ข้อความ")`);
  await page.evaluate(`window.__open("ลูกค้า 1")`);
  await page.waitFor(`!document.querySelector(".quota-banner")`);
  await page.evaluate(`document.querySelector(".chat-back").click()`);
  await page.waitFor(`!!document.querySelector(".quota-banner")`);
});

test("เดสก์ท็อปและแท็บเล็ต: ช่องพิมพ์อยู่ในจอเมื่อมีแถบเตือน", { skip: SKIP }, async () => {
  for (const [width, height] of [[1366, 768], [1024, 768]]) {
    await fresh({ width, height });
    await page.evaluate(`window.__banners(["health", "install"])`);
    await new Promise((r) => setTimeout(r, 80));
    const b = await page.evaluate(`Math.round(document.querySelector(".composer").getBoundingClientRect().bottom)`);
    assert.equal(b, height, `${width}px`);
    await shot(`${width}`);
  }
});
