"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../icons";
import { LabPager } from "../lab-results/lab-results-client";
import { bangkokToday } from "@/lib/appointment-rules";
import { HB_PAGE_SIZE, HB_STAFF_TABS, parseHbTab, reviewClass, reviewLabel, thDateShort, whenShort, type HbStaffTab, type VisitReview } from "@/lib/health-book-staff-rules";
import { shortHn } from "@/lib/health-book-rules";

interface Summary { waitToday: number; vaccines7: number; users: number }
interface WaitRow { vn: string; hn: string; name: string; date: string; time: string | null; doctor: string | null; drugs: string[]; review: VisitReview }
interface VaxRow { id: string; hn: string; name: string; vaccine: string; doseNo: number; doseTotal: number | null; givenOn: string; nextDue: string | null }
interface SelfRow { id: string; name: string; relation: string; owner: string | null; createdAt: string; meds: number; lastVital: string | null }
interface AllRow { hn: string; name: string; accounts: number; linkedAt: string; meds: number }
type Row = WaitRow | VaxRow | SelfRow | AllRow;

const RELATION: Record<string, string> = { self: "ตัวเอง", child: "ลูก", parent: "พ่อแม่", spouse: "คู่สมรส", other: "ครอบครัว" };
const hhmm = (t: string | null) => (t ?? "").slice(0, 5);

export function HealthBookListClient({ initialTab }: { initialTab: string | null }) {
  const router = useRouter();
  const today = bangkokToday();
  const [tab, setTab] = useState<HbStaffTab>(parseHbTab(initialTab));
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  const [date, setDate] = useState(today);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[]>([]);
  // แถวที่แสดงอยู่มาจากแท็บไหน (ระหว่างโหลดแท็บใหม่ แถวเดิมยังวาดด้วยรูปแบบของแท็บเดิม)
  const [rowsTab, setRowsTab] = useState<HbStaffTab>(tab);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { const t = setTimeout(() => setQd(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(1); }, [tab, qd, date]);

  const load = useCallback(async () => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setLoading(true);
    const p = new URLSearchParams({ tab, q: qd, page: String(page) });
    if (tab === "wait") p.set("date", date);
    const res = await fetch(`/api/health-book/staff?${p}`, { signal: ctrl.signal }).catch(() => null);
    if (ctrl.signal.aborted) return;
    const j = res?.ok ? await res.json().catch(() => null) : null;
    if (ctrl.signal.aborted) return;
    setFailed(!j);
    if (j) {
      setRows(j.rows ?? []);
      setRowsTab(parseHbTab(j.tab));
      setTotal(j.total ?? 0);
      setSummary(j.summary ?? null);
      if (typeof j.page === "number" && j.page !== page) setPage(j.page);
    }
    setLoading(false);
  }, [tab, qd, page, date]);
  useEffect(() => { load(); }, [load]);

  const pick = (t: HbStaffTab) => {
    setTab(t);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url);
  };
  const open = (hn: string, vn?: string) => router.push(`/health-book/${shortHn(hn)}${vn ? `?vn=${encodeURIComponent(vn)}` : ""}`);
  const startNo = (page - 1) * HB_PAGE_SIZE;
  const empty = !loading && !rows.length;
  const emptyText = failed ? "โหลดไม่สำเร็จ ลองใหม่อีกครั้ง" : rowsTab === "wait" ? (date === today ? "วันนี้ไม่มียาที่รอบันทึก" : "ไม่มี visit ที่มียาในวันนี้") : "ไม่มีรายการ";

  return (
    <div className="page lab-page hb-list">
      {/* มือถือ */}
      <div className="lab-m m-page">
        <header className="m-page-head with-back">
          <Link href="/menu" className="m-back" aria-label="กลับไปเมนู"><Icon name="chevronLeft" size={22} /></Link>
          <h1>สมุดสุขภาพ</h1>
        </header>
        <div className="lab-m-tabs" role="tablist" aria-label="กรองสมุดสุขภาพ">
          {HB_STAFF_TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => pick(t.key)}>
              {t.label}{t.key === "wait" && summary?.waitToday ? ` ${summary.waitToday}` : ""}
            </button>
          ))}
        </div>
        <div className="m-page-body">
          <section className="m-card lab-m-list">
            {loading && !rows.length && <div className="muted small">กำลังโหลด…</div>}
            {empty && <div className="muted small">{emptyText}</div>}
            {rows.map((r, i) => <MobileItem key={"vn" in r ? r.vn : "id" in r ? r.id : r.hn} r={r} tab={rowsTab} no={startNo + i + 1} today={today} onOpen={open} />)}
          </section>
          <LabPager page={page} total={total} size={HB_PAGE_SIZE} loading={loading} onPage={setPage} label="แบ่งหน้าสมุดสุขภาพ" />
        </div>
      </div>

      {/* คอม */}
      <div className="lab-head">
        <div>
          <h1>สมุดสุขภาพ</h1>
          <p className="muted small">ยาที่บันทึกจะแสดงในสมุดของคนไข้ทาง LINE ทันที · แสดงเฉพาะคนไข้ที่ผูก LINE แล้ว</p>
        </div>
      </div>
      <div className="lab-cards">
        <button type="button" className={`card lab-card warn ${tab === "wait" && date === today ? "on" : ""}`} onClick={() => { setDate(today); pick("wait"); }}>
          <span className="muted small">รอบันทึกยา วันนี้</span><b>{summary?.waitToday ?? "–"}</b>
        </button>
        <button type="button" className={`card lab-card ${tab === "vaccine" ? "on" : ""}`} onClick={() => pick("vaccine")}>
          <span className="muted small">วัคซีนดึงอัตโนมัติ 7 วัน</span><b>{summary?.vaccines7 ?? "–"}</b>
        </button>
        <div className="card lab-card"><span className="muted small">คนไข้ใช้สมุด</span><b>{summary ? summary.users.toLocaleString("th-TH") : "–"}</b></div>
      </div>
      <div className="lab-toolbar">
        <div className="lab-tabs" role="tablist">
          {HB_STAFF_TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`btn small ${tab === t.key ? "primary" : "ghost"}`} onClick={() => pick(t.key)}>{t.label}</button>
          ))}
        </div>
        <div className="lab-filters">
          <label className="search-box lab-search"><Icon name="search" size={16} /><input type="search" aria-label="ค้นชื่อ / HN" placeholder="ค้นชื่อ / HN" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {tab === "wait" && <label className="lab-date">วันที่<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} /></label>}
        </div>
      </div>
      <section className={`card lab-results-list ${loading && rows.length ? "lab-loading" : ""}`} aria-busy={loading}>
        {loading && !rows.length && <div className="muted small">กำลังโหลด…</div>}
        {empty && <div className="muted small">{emptyText}</div>}
        {rows.length > 0 && (
          <div className="report-table-wrap">
            <table className="report-table lab-table">
              <thead><Head tab={rowsTab} /></thead>
              <tbody>{rows.map((r, i) => <DeskRow key={"vn" in r ? r.vn : "id" in r ? r.id : r.hn} r={r} tab={rowsTab} no={startNo + i + 1} today={today} onOpen={open} />)}</tbody>
            </table>
          </div>
        )}
      </section>
      <LabPager page={page} total={total} size={HB_PAGE_SIZE} loading={loading} onPage={setPage} label="แบ่งหน้าสมุดสุขภาพ" />
    </div>
  );
}

function Head({ tab }: { tab: HbStaffTab }) {
  const cols: Record<HbStaffTab, string[]> = {
    wait: ["คนไข้", "มาตรวจ", "แพทย์", "ยาใน iService", "สมุด"],
    vaccine: ["คนไข้", "วัคซีน", "วันที่ฉีด", "เข็มถัดไป"],
    self: ["ชื่อ", "ผู้บันทึก (LINE)", "ยาในสมุด", "บันทึกค่าล่าสุด"],
    all: ["คนไข้", "บัญชี LINE", "ยาในสมุด", "ผูก LINE ล่าสุด"],
  };
  return (
    <tr>
      <th scope="col" className="lab-no-col">#</th>
      {cols[tab].map((c) => <th key={c} scope="col">{c}</th>)}
      {tab !== "self" && <th scope="col" className="lab-pdf-col"><span className="sr-only">ทำรายการ</span></th>}
    </tr>
  );
}

const doseText = (r: VaxRow) => `เข็ม ${r.doseNo}${r.doseTotal ? ` จาก ${r.doseTotal}` : ""}`;

function DeskRow({ r, tab, no, today, onOpen }: { r: Row; tab: HbStaffTab; no: number; today: string; onOpen: (hn: string, vn?: string) => void }) {
  const who = (name: string, hn?: string) => (
    <td className="lab-who">
      {hn ? <button type="button" className="lab-open" onClick={(e) => { e.stopPropagation(); onOpen(hn); }}>{name}</button> : <b>{name}</b>}
      {hn && <span className="muted small"> · HN {shortHn(hn)}</span>}
    </td>
  );
  if (tab === "wait") {
    const w = r as WaitRow;
    return (
      <tr className="lab-click" onClick={() => onOpen(w.hn, w.vn)}>
        <td className="lab-no-col lab-no">{no}</td>
        {who(w.name, w.hn)}
        <td data-label="มาตรวจ" className="nowrap">{thDateShort(w.date, today)} {hhmm(w.time)}</td>
        <td data-label="แพทย์">{w.doctor ?? "–"}</td>
        <td data-label="ยาใน iService" className="hb-drugs" title={w.drugs.join(", ")}>{w.drugs.join(", ")}</td>
        <td data-label="สมุด"><span className={`lab-chip ${reviewClass(w.review)}`}>{reviewLabel(w.review)}</span></td>
        <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}>
          <button type="button" className={`btn small ${w.review ? "ghost" : "primary"}`} onClick={() => onOpen(w.hn, w.vn)}>{w.review ? "แก้" : "บันทึกยา"}</button>
        </td>
      </tr>
    );
  }
  if (tab === "vaccine") {
    const v = r as VaxRow;
    return (
      <tr className="lab-click" onClick={() => onOpen(v.hn)}>
        <td className="lab-no-col lab-no">{no}</td>
        {who(v.name, v.hn)}
        <td data-label="วัคซีน">{v.vaccine} <span className="muted small">{doseText(v)}</span></td>
        <td data-label="วันที่ฉีด">{thDateShort(v.givenOn, today)}</td>
        <td data-label="เข็มถัดไป">{v.nextDue ? thDateShort(v.nextDue, today) : <span className="muted">–</span>}</td>
        <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}><button type="button" className="btn ghost small" onClick={() => onOpen(v.hn)}>เปิดสมุด</button></td>
      </tr>
    );
  }
  if (tab === "self") {
    const s = r as SelfRow;
    return (
      <tr>
        <td className="lab-no-col lab-no">{no}</td>
        <td className="lab-who"><b>{s.name}</b><span className="muted small"> · {RELATION[s.relation] ?? "ครอบครัว"}</span></td>
        <td data-label="ผู้บันทึก (LINE)">{s.owner ?? <span className="muted">–</span>}</td>
        <td data-label="ยาในสมุด">{s.meds ? `${s.meds} รายการ` : <span className="muted">–</span>}</td>
        <td data-label="บันทึกค่าล่าสุด">{s.lastVital ? whenShort(s.lastVital, today) : <span className="muted">–</span>}</td>
      </tr>
    );
  }
  const a = r as AllRow;
  return (
    <tr className="lab-click" onClick={() => onOpen(a.hn)}>
      <td className="lab-no-col lab-no">{no}</td>
      {who(a.name, a.hn)}
      <td data-label="บัญชี LINE">{a.accounts} บัญชี</td>
      <td data-label="ยาในสมุด">{a.meds ? `${a.meds} รายการ` : <span className="muted">–</span>}</td>
      <td data-label="ผูก LINE ล่าสุด">{whenShort(a.linkedAt, today)}</td>
      <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}><button type="button" className="btn ghost small" onClick={() => onOpen(a.hn)}>เปิดสมุด</button></td>
    </tr>
  );
}

function MobileItem({ r, tab, no, today, onOpen }: { r: Row; tab: HbStaffTab; no: number; today: string; onOpen: (hn: string, vn?: string) => void }) {
  if (tab === "self") {
    const s = r as SelfRow;
    return (
      <div className="lab-m-item">
        <div className="lab-m-top"><span className="lab-m-name"><span className="lab-no">{no}.</span> {s.name}<span className="muted"> · {RELATION[s.relation] ?? "ครอบครัว"}</span></span></div>
        <div className="lab-m-meta"><span className="muted">{s.owner ? `LINE ${s.owner}` : "บันทึกเอง"}{s.meds ? ` · ยา ${s.meds} รายการ` : ""}</span></div>
      </div>
    );
  }
  const hn = (r as WaitRow | VaxRow | AllRow).hn;
  const name = (r as WaitRow | VaxRow | AllRow).name;
  const w = tab === "wait" ? (r as WaitRow) : null;
  const v = tab === "vaccine" ? (r as VaxRow) : null;
  const a = tab === "all" ? (r as AllRow) : null;
  return (
    <div className="lab-m-item" onClick={() => onOpen(hn, w?.vn)}>
      <div className="lab-m-top">
        <span className="lab-m-name"><span className="lab-no">{no}.</span> {name}<span className="muted"> · HN {shortHn(hn)}</span></span>
        <span className="lab-m-date">{w ? `${thDateShort(w.date, today)} ${hhmm(w.time)}` : v ? thDateShort(v.givenOn, today) : a ? `${a.accounts} บัญชี` : ""}</span>
      </div>
      <div className="lab-m-meta">
        {w && <span className={`lab-chip ${reviewClass(w.review)}`}>{reviewLabel(w.review)}</span>}
        <span className="muted hb-one">{w ? w.drugs.join(", ") : v ? `${v.vaccine} ${doseText(v)}` : a ? (a.meds ? `ยาในสมุด ${a.meds} รายการ` : "ยังไม่มียาในสมุด") : ""}</span>
      </div>
      {w && <button type="button" className="lab-m-btn" onClick={(e) => { e.stopPropagation(); onOpen(hn, w.vn); }}>{w.review ? "แก้" : "บันทึกยา"}</button>}
    </div>
  );
}
