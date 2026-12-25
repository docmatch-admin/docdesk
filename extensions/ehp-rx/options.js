const $ = (id) => document.getElementById(id);
(async () => {
  const s = await chrome.storage.local.get(["base", "token"]);
  $("base").value = s.base || "https://docdesk-tau.vercel.app";
  $("token").value = s.token || "";
})();
$("save").onclick = async () => {
  const base = $("base").value.trim().replace(/\/+$/, "");
  const token = $("token").value.trim();
  const msg = $("msg");
  if (!/^https:\/\//.test(base)) { msg.className = "bad"; msg.textContent = "ที่อยู่ DocDesk ต้องขึ้นต้นด้วย https://"; return; }
  await chrome.storage.local.set({ base, token });
  msg.className = "muted"; msg.textContent = "กำลังทดสอบ…";
  const r = await chrome.runtime.sendMessage({ type: "test" }).catch(() => null);
  if (r?.ok) { msg.className = "ok"; msg.textContent = `ใช้ได้ · เครื่องนี้ชื่อ "${r.device}" ใน DocDesk`; }
  else { msg.className = "bad"; msg.textContent = r?.error || "ทดสอบไม่ผ่าน"; }
};
