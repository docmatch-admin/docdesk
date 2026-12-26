// เฝ้าหน้า EHP CiS: ตารางสั่งยานิ่ง 2 วินาที → ส่งให้ background (ส่งซ้ำเฉพาะเมื่อมีอะไรเปลี่ยน)
(function () {
  if (window.top !== window || window.__docdeskRxOn) return; // ใส่ซ้ำ (ตอนติดตั้ง/อัปเดต) ไม่ทำงานซ้อน
  window.__docdeskRxOn = true;
  let lastSeen = 0;
  let timer = null;
  const last = new Map();
  let lastLayout = 0;

  function scan() {
    let r;
    try { r = window.DocDeskReadRx(document); } catch (e) { return; }
    if (r.status === "ok") {
      // บอก background ว่าเห็นหน้าสั่งยา (นาทีละครั้ง) ให้ดูในหน้าต่างเล็กได้ว่าส่วนขยายทำงานอยู่
      if (Date.now() - lastSeen > 60_000) { lastSeen = Date.now(); chrome.runtime.sendMessage({ type: "seen", hn: r.payload.hn, count: r.payload.items.length }).catch(() => {}); }
      if (!r.payload.items.length) return;
      const key = `${r.payload.hn}|${r.payload.date}|${r.payload.time || ""}`;
      const sig = JSON.stringify(r.payload.items);
      if (last.get(key) === sig) return;
      last.set(key, sig);
      chrome.runtime.sendMessage({ type: "rx", payload: r.payload }).catch(() => last.delete(key));
    } else if (r.status === "layout" && Date.now() - lastLayout > 60_000) {
      lastLayout = Date.now();
      chrome.runtime.sendMessage({ type: "layout", reason: r.reason }).catch(() => {});
    }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(scan, 2000); };
  new MutationObserver(later).observe(document.body, { subtree: true, childList: true, characterData: true });
  setInterval(scan, 10_000);
})();
