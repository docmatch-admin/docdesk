// ส่งวิธีใช้ยาเข้า DocDesk · ส่งไม่ได้ (เน็ตหลุด) เก็บไว้ลองใหม่ทุก 1 นาที · ไอคอน: ! = มีปัญหา ? = หาตารางไม่เจอ
const DEFAULT_BASE = "https://docdesk-tau.vercel.app";

async function settings() {
  const s = await chrome.storage.local.get(["base", "token"]);
  return { base: (s.base || DEFAULT_BASE).replace(/\/+$/, ""), token: s.token || "" };
}
async function setStatus(patch) {
  const { status = {} } = await chrome.storage.local.get("status");
  const next = { ...status, ...patch };
  await chrome.storage.local.set({ status: next });
  // ไอคอน: ! แดง = มีปัญหา · ? ส้ม = หาตารางไม่เจอ · ตัวเลขเขียว = ส่งวันนี้กี่ครั้ง · ว่าง = ยังไม่เห็นหน้าสั่งยา
  const bad = next.error ? "!" : next.layout ? "?" : "";
  const sentToday = next.today === new Date().toDateString() ? next.todayCount || 0 : 0;
  const text = bad || (sentToday ? String(sentToday) : next.seenAt ? "✓" : "");
  await chrome.action.setBadgeText({ text });
  if (text) await chrome.action.setBadgeBackgroundColor({ color: bad === "!" ? "#b3263a" : bad ? "#d97706" : "#15803d" });
}

async function send(payload) {
  const { base, token } = await settings();
  if (!token) { await setStatus({ error: "ยังไม่ได้ใส่รหัสเครื่อง (คลิกขวาที่ไอคอน → ตัวเลือก)" }); return false; }
  try {
    const r = await fetch(`${base}/api/rx-capture`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { await setStatus({ error: j.error || "รหัสเครื่องใช้ไม่ได้" }); return true; } // ลองใหม่ก็ไม่ผ่าน
    if (!r.ok) { await setStatus({ error: j.error || `ส่งไม่สำเร็จ (${r.status})` }); return r.status === 400; }
    const today = new Date().toDateString();
    const { status = {} } = await chrome.storage.local.get("status");
    await setStatus({ error: null, layout: null, lastAt: Date.now(), lastHn: payload.hn, lastCount: j.saved ?? payload.items.length, todayCount: (status.today === today ? status.todayCount || 0 : 0) + 1, today });
    return true;
  } catch (e) {
    await setStatus({ error: "ต่อ DocDesk ไม่ได้ จะลองใหม่เอง" });
    return false;
  }
}

async function queue(payload) {
  const { pending = {} } = await chrome.storage.local.get("pending");
  pending[`${payload.hn}|${payload.date}|${payload.time || ""}`] = payload;
  await chrome.storage.local.set({ pending });
}
async function flush() {
  const { pending = {} } = await chrome.storage.local.get("pending");
  for (const [k, p] of Object.entries(pending)) {
    if (await send(p)) { delete pending[k]; } else break;
  }
  await chrome.storage.local.set({ pending });
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    try {
    if (msg?.type === "rx") {
      await queue(msg.payload); await flush();
      const { status = {}, pending = {} } = await chrome.storage.local.get(["status", "pending"]);
      reply({ ok: !status.error, error: status.error || null, waiting: Object.keys(pending).length });
      return;
    }
    else if (msg?.type === "seen") await setStatus({ seenAt: Date.now(), seenHn: msg.hn, seenCount: msg.count, layout: null });
    else if (msg?.type === "layout") await setStatus({ layout: msg.reason || "หาตารางสั่งยาไม่เจอ", layoutAt: Date.now() });
    else if (msg?.type === "test") {
      const { base, token } = await settings();
      try {
        const r = await fetch(`${base}/api/rx-capture`, { headers: { Authorization: `Bearer ${token}` } });
        const j = await r.json().catch(() => ({}));
        if (r.ok) await setStatus({ error: null });
        reply(r.ok ? { ok: true, device: j.device } : { ok: false, error: j.error || `ไม่ผ่าน (${r.status})` });
      } catch { reply({ ok: false, error: "ต่อ DocDesk ไม่ได้" }); }
      return;
    }
    reply({ ok: true });
    } catch { try { reply({ ok: false }); } catch {} }
  })();
  return true;
});

chrome.alarms.create("flush", { periodInMinutes: 1 }).catch?.(() => {});
// Chrome อาจพักส่วนขยายระหว่างทำงาน (ข้อความ "No SW") · ไม่ต้องขึ้นข้อผิดพลาด รอบถัดไปลองใหม่เอง
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "flush") flush().catch(() => {}); });

// แท็บ EHP ที่เปิดค้างไว้ก่อนติดตั้ง/อัปเดต: Chrome ไม่ใส่ส่วนขยายให้เอง ต้องใส่เอง (ไม่งั้นต้องกด F5 ก่อน)
async function injectOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ["https://cispoc.ehp.co.th/*", "https://cis.ehp.co.th/*"] }).catch(() => []);
  for (const t of tabs) {
    if (!t.id) continue;
    await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["read-rx.js", "content.js"] }).catch(() => {});
  }
}
chrome.runtime.onInstalled.addListener(() => { injectOpenTabs().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { injectOpenTabs().catch(() => {}); });
