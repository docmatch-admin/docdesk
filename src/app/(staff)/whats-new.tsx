"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { WhatsNewEntry } from "@/lib/whats-new";
import { Icon } from "./icons";

const thaiDate = (d: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date(`${d}T12:00:00+07:00`));

const Ctx = createContext<(() => void) | null>(null);

/**
 * หน้าต่าง "มีอะไรใหม่" กลางจอ: เด้งเองตอนเปิดแอปครั้งแรกของวันถ้ามีอัปเดตที่ยังไม่อ่าน
 * (server ตัดสินมาแล้วว่าจะเด้งไหม) · ปิด = อ่านแล้ว · เปิดอ่านย้อนหลังได้จากปุ่มในเมนู
 * บันทึก "วันนี้เปิดแล้ว" วันละครั้ง ไม่เขียนทุกครั้งที่โหลดหน้า
 */
export function WhatsNewProvider({ autoOpen, firstOpenToday, unseen, all, children }: {
  autoOpen: boolean; firstOpenToday: boolean; unseen: WhatsNewEntry[]; all: WhatsNewEntry[]; children: React.ReactNode;
}) {
  const [open, setOpen] = useState<"unseen" | "all" | null>(autoOpen ? "unseen" : null);
  const marked = useRef(false);

  const mark = useCallback((read: boolean) => {
    fetch("/api/whats-new", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ read }) }).catch(() => {});
  }, []);

  // เปิดครั้งแรกของวันแต่ไม่มีอะไรใหม่: บันทึกวันอย่างเดียว (อัปเดตที่ออกทีหลังจะรอขึ้นพรุ่งนี้)
  useEffect(() => {
    if (firstOpenToday && !autoOpen && !marked.current) { marked.current = true; mark(false); }
  }, [firstOpenToday, autoOpen, mark]);

  const close = useCallback(() => {
    if (open === "unseen" || unseen.length) mark(true);
    setOpen(null);
  }, [open, unseen.length, mark]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.code === "Escape") { e.preventDefault(); close(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  const list = open === "unseen" ? unseen : all;
  return (
    <Ctx.Provider value={() => setOpen("all")}>
      {children}
      {open && (
        <div className="wn-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="wn-card" role="dialog" aria-modal="true" aria-labelledby="wn-title">
            <div className="wn-head">
              <span className="wn-icon" aria-hidden="true"><Icon name="sparkle" size={22} /></span>
              <b id="wn-title">{open === "unseen" ? "DocDesk มีอะไรใหม่" : "อัปเดตทั้งหมด"}</b>
            </div>
            <div className="wn-body">
              {list.length === 0 && <p className="muted">ยังไม่มีอัปเดต</p>}
              {list.map((e) => (
                <section key={e.id} className="wn-entry">
                  <div className="wn-entry-head"><b>{e.title}</b><span className="muted small">{thaiDate(e.date)}</span></div>
                  <ul>{e.items.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </section>
              ))}
            </div>
            <div className="wn-foot">
              <button autoFocus className="btn primary" onClick={close}>รับทราบ</button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

/** ปุ่ม "มีอะไรใหม่" ในเมนู: เปิดอ่านอัปเดตย้อนหลัง */
export function WhatsNewButton({ row = false }: { row?: boolean }) {
  const openAll = useContext(Ctx);
  if (!openAll) return null;
  if (row) {
    return (
      <button type="button" className="m-row" onClick={openAll}>
        <Icon name="sparkle" size={22} />
        <span className="m-row-label">มีอะไรใหม่</span>
        <Icon name="chevronRight" size={16} />
      </button>
    );
  }
  return <button type="button" className="btn ghost small" onClick={openAll}>มีอะไรใหม่</button>;
}
