"use client";

import { useEffect, useState } from "react";
import { DEPOSIT_STATUS_LABEL, formatBaht, type Deposit } from "@/lib/deposit-rules";

/** มัดจำของแชทนี้ (แผงขวา) · ปุ่มออกใบอยู่ที่เดิมเสมอ · ไม่มีมัดจำก็ยังเห็นหัวกล่องและปุ่ม */
export function DepositsBlock({ conversationId, blurred, reloadKey, onNew, onOpen }: {
  conversationId: string; blurred: boolean; reloadKey: number; onNew: () => void; onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<Deposit[]>([]);
  useEffect(() => {
    let alive = true;
    setRows([]);
    fetch(`/api/deposits?conversation=${encodeURIComponent(conversationId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive) setRows(j?.rows ?? []); }).catch(() => {});
    return () => { alive = false; };
  }, [conversationId, reloadKey]);

  return (
    <section className={`side-block dep-side ${blurred ? "sensitive-blur" : ""}`}>
      <div className="appt-side-head">
        <h3 className="appt-side-title">เงินมัดจำ</h3>
        <button type="button" className="link-btn appt-side-add" onClick={onNew}>+ ออกใบรับมัดจำ</button>
      </div>
      {rows.map((d) => (
        <button key={d.id} type="button" className="dep-side-row" onClick={() => onOpen(d.id)}>
          <span className="dep-side-no">{d.receipt_no}</span>
          <span className="dep-side-amt">฿{formatBaht(d.amount)}</span>
          <span className={`dep-status ${d.status}`}>{DEPOSIT_STATUS_LABEL[d.status]}</span>
        </button>
      ))}
    </section>
  );
}
