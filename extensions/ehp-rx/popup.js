const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c]);
const pad = (n) => String(n).padStart(2, "0");
const at = (t) => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String((d.getFullYear() + 543) % 100).padStart(2, "0")} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
(async () => {
  const { status = {}, token, pending = {} } = await chrome.storage.local.get(["status", "token", "pending"]);
  const el = document.getElementById("state");
  const rows = [];
  if (!token) rows.push(`<div class="row bad">ยังไม่ได้ใส่รหัสเครื่อง กด "ตั้งค่า"</div>`);
  else if (status.error) rows.push(`<div class="row bad">${esc(status.error)}</div>`);
  else if (status.layout) rows.push(`<div class="row warn">${esc(status.layout)} · EHP อาจเปลี่ยนหน้าจอ แจ้งผู้ดูแลระบบ</div>`);
  else rows.push(`<div class="row ok">ทำงานปกติ</div>`);
  rows.push(`<div class="row"><span class="muted">ส่งล่าสุด</span><span>${status.lastAt ? at(status.lastAt) : "–"}</span></div>`);
  const today = new Date().toDateString();
  rows.push(`<div class="row"><span class="muted">ส่งวันนี้</span><span>${status.today === today ? status.todayCount || 0 : 0} ครั้ง</span></div>`);
  const waiting = Object.keys(pending).length;
  if (waiting) rows.push(`<div class="row"><span class="muted">รอส่งใหม่</span><span>${waiting}</span></div>`);
  el.innerHTML = rows.join("");
  document.getElementById("opts").onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
})();
