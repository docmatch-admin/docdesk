"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveSnapshot, snapshotOf } from "@/lib/snapshot";
import { bangkokToday, thaiShortDate } from "@/lib/appointment-rules";
import { DEPOSIT_STATUS_LABEL, depositOverdue, formatBaht, type Deposit, type DepositStatus } from "@/lib/deposit-rules";
import { Icon } from "../icons";
import { DepositDrawer, depositDateTime } from "./deposit-drawer";

type Tab = DepositStatus | "overdue" | "all";
interface Totals { openCount: number; openAmount: number; overdueCount?: number }
const TABS: { key: Tab; label: string }[] = [
  { key: "open", label: "ค้างอยู่" }, { key: "overdue", label: "เลยวันนัด" }, { key: "used", label: "ใช้แล้ว" }, { key: "refunded", label: "คืนเงินแล้ว" }, { key: "all", label: "ทั้งหมด" },
];
const PAGE_SIZE = 20;

/** รายการใบรับมัดจำ: แบ่งหน้าละ 20 · กดแถวเปิดแผงขวา · ออกใบใหม่แบบกรอกเองได้ (ลูกค้าโอนโดยไม่ได้ทักแชท) */
export function DepositsClient({ isAdmin, initialId }: { isAdmin: boolean; initialId: string | null }) {
  const [tab, setTab] = useState<Tab>("open");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Deposit[]>([]);
  const [total, setTotal] = useState(0);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [loading, setLoading] = useState(true);
  const [drawer, setDrawer] = useState<{ id?: string; isNew?: boolean } | null>(initialId ? { id: initialId } : null);
  const [toast, setToast] = useState("");

  const shownKey = useRef("");
  const load = useCallback(async () => {
    setLoading(true);
    const p = new URLSearchParams({ status: tab, q, page: String(page) });
    const key = `deposits?${p}`;
    const show = (d: { rows?: Deposit[]; total?: number; totals?: Totals }) => { setRows(d.rows ?? []); setTotal(d.total ?? 0); setTotals(d.totals ?? null); };
    const snap = shownKey.current !== key ? snapshotOf<Parameters<typeof show>[0]>(key) : null;
    shownKey.current = key;
    if (snap) show(snap);
    const j = await fetch(`/api/deposits?${p}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (shownKey.current !== key) return;
    setLoading(false);
    if (!j || j.error) return;
    saveSnapshot(key, j);
    show(j);
  }, [tab, q, page]);
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t); }, [load, q]);

  const today = bangkokToday();
  const last = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="page dep-page">
      <header className="m-page-head with-back dep-m-head">
        <Link href="/menu" className="m-back" aria-label="กลับไปเมนู"><Icon name="chevronLeft" size={22} /></Link>
        <h1>เงินมัดจำ</h1>
      </header>
      <div className="page-toolbar dep-head">
        <h1>เงินมัดจำ</h1>
        <button type="button" className="btn primary" onClick={() => setDrawer({ isNew: true })}>+ ออกใบรับมัดจำ</button>
      </div>
      {totals && (
        <div className="lab-cards">
          <div className="card lab-card"><span className="muted small">มัดจำค้างอยู่</span><b>{totals.openCount} ใบ</b></div>
          <div className="card lab-card"><span className="muted small">ยอดค้างรวม</span><b>฿{formatBaht(totals.openAmount)}</b></div>
          <button type="button" className={`card lab-card ${totals.overdueCount ? "warn" : ""} ${tab === "overdue" ? "on" : ""}`} onClick={() => { setTab("overdue"); setPage(1); }}><span className="muted small">เลยวันนัด ยังไม่หัก/คืน</span><b>{totals.overdueCount ?? 0} ใบ</b></button>
        </div>
      )}
      <div className="lab-toolbar">
        <div className="lab-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`btn small ${tab === t.key ? "primary" : "ghost"}`}
              onClick={() => { setTab(t.key); setPage(1); }}>{t.label}</button>
          ))}
        </div>
        <label className="search-box lab-search"><Icon name="search" size={16} /><input type="search" aria-label="ค้นเลขที่ / ชื่อ / เบอร์ / HN" placeholder="ค้นเลขที่ / ชื่อ / เบอร์ / HN" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
      </div>
      <section className={`card dep-list ${loading && rows.length ? "lab-loading" : ""}`} aria-busy={loading}>
        {loading && !rows.length && <div className="muted small">กำลังโหลด…</div>}
        {!loading && !rows.length && <div className="muted small">ไม่มีรายการ</div>}
        {rows.length > 0 && (
          <div className="report-table-wrap">
            <table className="report-table dep-table">
              <thead><tr><th scope="col">เลขที่</th><th scope="col">ลูกค้า</th><th scope="col">บริการ / วันนัด</th><th scope="col" className="num">ยอดเงิน</th><th scope="col">โอนเมื่อ</th><th scope="col">สถานะ</th></tr></thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="lab-click" onClick={() => setDrawer({ id: d.id })}>
                    <td data-label="เลขที่"><button type="button" className="lab-open" onClick={(e) => { e.stopPropagation(); setDrawer({ id: d.id }); }}>{d.receipt_no}</button></td>
                    <td data-label="ลูกค้า">{d.customer_name}{d.hn && <span className="muted small"> · HN {d.hn.replace(/^0+(?=\d)/, "")}</span>}</td>
                    <td data-label="บริการ">{d.service || "–"}{d.appoint_date && <span className="muted small"> · {thaiShortDate(d.appoint_date)}</span>}</td>
                    <td data-label="ยอดเงิน" className="num">{formatBaht(d.amount)}</td>
                    <td data-label="โอนเมื่อ">{depositDateTime(d.paid_at)}</td>
                    <td data-label="สถานะ"><span className={`dep-status ${depositOverdue(d, today) ? "late" : d.status}`}>{depositOverdue(d, today) ? "เลยวันนัด" : DEPOSIT_STATUS_LABEL[d.status]}</span>{d.status === "used" && d.used_receipt_no && <span className="muted small"> {d.used_receipt_no}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {last > 1 && (
        <nav className="lab-pager" aria-label="เลือกหน้า">
          <button type="button" className="btn ghost small" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="หน้าก่อน">‹</button>
          <span className="muted small">หน้า {page} / {last}</span>
          <button type="button" className="btn ghost small" disabled={page >= last} onClick={() => setPage(page + 1)} aria-label="หน้าถัดไป">›</button>
        </nav>
      )}
      {drawer && (
        <DepositDrawer id={drawer.id} isAdmin={isAdmin} onClose={() => setDrawer(null)}
          onChanged={(msg) => { setToast(msg); setTimeout(() => setToast(""), 2500); load(); window.dispatchEvent(new CustomEvent("docdesk:deposit-changed")); }} />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
