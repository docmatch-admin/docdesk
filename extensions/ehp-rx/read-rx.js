// อ่านตาราง "สั่งยา" ของ EHP CiS (หน้า One Stop Service) · อ่านอย่างเดียว ไม่กด ไม่แก้อะไรในหน้า
// คืน { status: "ok", payload } · "none" (ไม่ได้อยู่หน้าสั่งยา) · "layout" (อยู่หน้าสั่งยาแต่หาตาราง/ข้อมูลคนไข้ไม่เจอ)
(function (root) {
  const clean = (s) => (s || "").replace(/Cell value has been edited/g, "").replace(/\s+/g, " ").trim();
  const visible = (el) => !!el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;

  function headerText(h) {
    const inner = h.querySelector(".x-column-header-text-inner") || h.querySelector(".x-column-header-text") || h;
    return clean(inner.textContent);
  }

  /** ช่อง HN / วันที่ / เวลา ใน fieldset ที่มีหัวข้อนี้ (ใกล้ตารางที่สุด) */
  function visitInfo(grid) {
    let a = grid.parentElement;
    // ไล่ขึ้นจนถึง <html> (ใน EHP ฟอร์มข้อมูลการรับบริการอาจอยู่คนละกล่องกับตารางสั่งยา)
    while (a) {
      const sets = [...a.querySelectorAll("fieldset")];
      const want = (title) => sets.find((f) => clean(f.querySelector("legend") && f.querySelector("legend").textContent) === title);
      const visit = want("ข้อมูลการรับบริการ");
      if (visit) {
        const vals = [...visit.querySelectorAll("input")].map((i) => (i.value || "").trim());
        const person = want("ข้อมูลผู้รับบริการ");
        const pvals = person ? [...person.querySelectorAll("input")].map((i) => (i.value || "").trim()) : [];
        const hn = vals.find((v) => /^\d{6,12}$/.test(v)) || pvals.find((v) => /^\d{6,12}$/.test(v)) || null;
        const date = vals.find((v) => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v)) || null;
        const time = vals.find((v) => /^\d{1,2}:\d{2}$/.test(v)) || null;
        return { hn, date, time };
      }
      a = a.parentElement;
    }
    return null;
  }

  function readRx(doc) {
    const grids = [...doc.querySelectorAll(".x-grid")].filter(visible);
    for (const g of grids) {
      const heads = [...g.querySelectorAll(".x-column-header")].filter((h) => h.offsetWidth > 0);
      const names = heads.map(headerText);
      const iName = names.indexOf("ชื่อรายการ"), iUse = names.indexOf("วิธีใช้"), iQty = names.indexOf("จำนวน");
      if (iName < 0 || iUse < 0) continue;
      const info = visitInfo(g);
      if (!info || !info.hn || !info.date) return { status: "layout", reason: "ไม่เจอ HN หรือวันที่รับบริการ" };
      const cellOf = (row, i) => {
        const h = heads[i];
        const byId = h && h.id ? row.querySelector(".x-grid-cell-" + CSS.escape(h.id)) : null;
        const td = byId || row.querySelectorAll(".x-grid-cell")[i];
        return clean(td && td.textContent);
      };
      const items = [...g.querySelectorAll(".x-grid-item")].map((row) => ({
        name: cellOf(row, iName), usage: cellOf(row, iUse), qty: iQty >= 0 ? cellOf(row, iQty) : "",
      })).filter((x) => x.name && x.usage);
      return { status: "ok", payload: { hn: info.hn, date: info.date, time: info.time, items } };
    }
    // อยู่แท็บ "สั่งยา" แต่หาตารางไม่เจอ = EHP เปลี่ยนหน้าจอ
    const onRxTab = [...doc.querySelectorAll(".x-tab-active")].some((t) => visible(t) && clean(t.textContent) === "สั่งยา");
    return onRxTab ? { status: "layout", reason: "หาตารางสั่งยาไม่เจอ" } : { status: "none" };
  }

  root.DocDeskReadRx = readRx;
})(typeof window !== "undefined" ? window : globalThis);
