"use client";

import { saveSnapshot, snapshotOf } from "@/lib/snapshot";
import { DateInput } from "@/components/date-input";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../icons";
import { everyVisible } from "@/lib/visible-poll";
import { AvatarImg } from "../avatar-img";
import { SelfDrawer } from "./self-drawer";
import { LabPager } from "../lab-results/lab-results-client";
import { bangkokToday } from "@/lib/appointment-rules";
import { HB_PAGE_SIZE, HB_SORT_DEFAULT_DIR, HB_STAFF_TABS, HB_TAB_SORTS, parseHbSort, rowsThatFit, type HbSort, parseHbTab, reviewClass, reviewLabel, thDateShort, vaxReviewClass, vaxReviewLabel, type VaxReview, whenShort, type HbStaffTab, type VisitReview } from "@/lib/health-book-staff-rules";
import { shortHn } from "@/lib/health-book-rules";
import { refillText } from "@/lib/refill-rules";

/** หน้าต่างพิมพ์ฉลากตัวเดียวกับในสมุด (โหลดเมื่อกดพิมพ์) */
const LabelDrawer = dynamic(() => import("./[hn]/label-drawer").then((m) => m.LabelDrawer), { ssr: false });

/** เครื่องหมอยังไม่ส่งวิธีใช้จาก EHP CiS วันนี้ */
const RX_QUIET = "วันนี้ยังไม่ได้รับวิธีใช้ยาจาก EHP · ตรวจว่าเครื่องหมอเปิดส่วนขยาย DocDesk ไว้";
interface Summary { waitMeds: number; waitVax: number; users: number; refill?: number; rxQuiet?: boolean }
interface UserRow { uid: string; name: string | null; avatar: string | null; books: { label: string; hn: string | null; personId: string | null }[]; usedAt: string }
/** บัญชีนี้ยังไม่ผูก HN ของใครเลย */
const noHn = (u: UserRow) => !u.books.some((b) => b.hn);
interface WaitRow { vn: string; hn: string; name: string; date: string; time: string | null; doctor: string | null; line?: boolean; drugs: string[]; review: VisitReview; asked?: number; skip?: "finished" | "stale" | null }
/** ปุ่มของ visit: บันทึกยา → พิมพ์ฉลาก → พิมพ์อีกครั้ง */
const waitAction = (w: WaitRow) => (w.asked || !w.review ? "บันทึกยา" : w.review.status === "none" ? "แก้" : w.review.ehp ? "ตรวจสอบ" : w.review.relabel ? "พิมพ์ใหม่" : w.review.printed ? "พิมพ์อีกครั้ง" : "พิมพ์ฉลาก");
/** กดแล้วเปิดหน้าต่างพิมพ์ในหน้ารายการเลย (ยาครบแล้ว ไม่มีอะไรค้าง) */
const canPrintHere = (w: WaitRow) => !w.asked && w.review?.status === "recorded" && !w.review.ehp;
interface ListData { rows?: Row[]; tab: string; total?: number; summary?: Summary | null; fetchedAt?: string | null }
interface VaxRow { vn: string; hn: string; name: string; date: string; time: string | null; doctor: string | null; line?: boolean; vaccines: string[]; review: VaxReview }
interface AllRow { hn: string; name: string; accounts: number; linkedAt: string; usedAt: string | null; meds: number }
/** ยาใกล้หมด: appt = นัดที่ลงไว้แล้ว · contactedAt = กดว่าติดต่อแล้ว */
interface RefillRow { hn: string; name: string; line: boolean; endDate: string; daysLeft: number; drugs: string[]; appt: string | null; contactedAt: string | null }
const refillChip = (r: RefillRow, today: string): [string, string] => (r.appt ? [`มีนัด ${thDateShort(r.appt, today)}`, "ok"] : r.contactedAt ? ["ติดต่อแล้ว", "ok"] : ["รอติดต่อ", "wait"]);
type Row = WaitRow | VaxRow | AllRow | UserRow | RefillRow;

/** ความสูงหัวตาราง / แถวปกติ (ปุ่มเล็ก 32px + ขอบ) ใช้คำนวณจำนวนแถวที่ใส่ได้ */
const HEAD_H = 34, ROW_H = 37;
const hhmm = (t: string | null) => (t ?? "").slice(0, 5);

/** สัดส่วนความกว้างคอลัมน์ต่อแท็บ (table-layout: fixed) ให้ช่องไม่ขยับเมื่อเปลี่ยนหน้า · #, ...คอลัมน์, ปุ่มทำรายการ */
const COL_WIDTHS: Record<HbStaffTab, (number | string)[]> = {
  // ช่องปุ่มกว้างคงที่ ปุ่มจึงไม่ล้นขอบตารางไม่ว่าจอกว้างแค่ไหน · ชื่อคนไข้กินที่เหลือ
  wait: ["40px", "auto", "128px", 13, 22, "152px", "120px"],
  vaccine: ["40px", "auto", "128px", 13, 22, "152px", "120px"],
  refill: ["40px", "auto", "96px", "120px", 32, "152px", "120px"],
  users: [4, 26, 48, 14, 8],
  all: [4, 22, 10, 22, 10, 14, 10, 8],
};
export interface ListInitial { page?: string; q?: string; sort?: string; dir?: string; date?: string; nolink?: string }

/** สถานะรายการตอนเปิด: ใช้ URL จริงในเบราว์เซอร์ก่อน (กดกลับแล้ว Next ส่ง props เก่าจาก cache มา ซึ่งไม่มี page/ค้นหาที่เพิ่ง replaceState) ไม่มี window = ใช้ props จากเซิร์ฟเวอร์ */
function listStateFromUrl(tab: string | null, initial: ListInitial): { tab: string | null; initial: ListInitial } {
  if (typeof window === "undefined") return { tab, initial };
  const u = new URLSearchParams(window.location.search);
  return { tab: u.get("tab") ?? tab, initial: { page: u.get("page") ?? undefined, q: u.get("q") ?? undefined, sort: u.get("sort") ?? undefined, dir: u.get("dir") ?? undefined, date: u.get("date") ?? undefined, nolink: u.get("nolink") ?? undefined } };
}

export function HealthBookListClient({ initialTab: tabProp, initial: initialProp = {}, canChat = true }: { initialTab: string | null; initial?: ListInitial; canChat?: boolean }) {
  const { tab: initialTab, initial } = useState(() => listStateFromUrl(tabProp, initialProp))[0];
  const router = useRouter();
  const today = bangkokToday();
  const [tab, setTab] = useState<HbStaffTab>(parseHbTab(initialTab));
  // สถานะรายการอยู่ใน URL (tab/page/q/sort/dir/date) เพื่อกด "กลับ" จากสมุดรายคนแล้วได้หน้าเดิมจริง ๆ
  const [q, setQ] = useState(initial.q ?? "");
  const [qd, setQd] = useState(initial.q ?? "");
  // เลือกวัน (ไม่บังคับ): ว่าง = ทุก visit 30 วัน
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(initial.date ?? "") && (initial.date as string) <= today ? (initial.date as string) : "");
  // แท็บคนที่ใช้สมุด: ดูเฉพาะบัญชีที่ยังไม่ผูก HN
  const [nolink, setNolink] = useState(initial.nolink === "1");
  const [page, setPage] = useState(1);
  const restorePage = useRef<number | null>(Number.isInteger(Number(initial.page)) && Number(initial.page) > 1 ? Number(initial.page) : null);
  const [rows, setRows] = useState<Row[]>([]);
  const [selfOpen, setSelfOpen] = useState<string | null>(null);
  const [printFor, setPrintFor] = useState<{ hn: string; vn: string } | null>(null);
  // แท็บคนไข้ทั้งหมด: กดหัวคอลัมน์เรียง · กดซ้ำกลับทิศ
  const [sort, setSort] = useState<{ by: HbSort; dir: "asc" | "desc" }>(() => { const by = parseHbSort(initial.sort, parseHbTab(initialTab)); return { by, dir: initial.dir === "asc" || initial.dir === "desc" ? initial.dir : HB_SORT_DEFAULT_DIR[by] }; });
  const pickSort = (by: HbSort) => setSort((cur) => (cur.by === by ? { by, dir: cur.dir === "asc" ? "desc" : "asc" } : { by, dir: HB_SORT_DEFAULT_DIR[by] }));
  // แถวที่แสดงอยู่มาจากแท็บไหน (ระหว่างโหลดแท็บใหม่ แถวเดิมยังวาดด้วยรูปแบบของแท็บเดิม)
  const [rowsTab, setRowsTab] = useState<HbStaffTab>(tab);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  // ยาจาก iService: ดึงวันนี้ทันทีเมื่อเปิดหน้ารอบันทึก และทุก 30 วินาทีระหว่างเปิดหน้าไว้
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const abort = useRef<AbortController | null>(null);
  // คอม: กล่องตารางสูงเต็มที่ว่าง (CSS ของหน้าผลแล็บ) → ขอแถวเท่าที่ใส่ได้ที่ความสูงแถวปกติ แล้วยืดแถวให้เต็มพอดี
  // มือถือ: 12 แถว · null = ยังไม่ได้วัด (ยังไม่โหลด)
  const listRef = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    const desktop = window.matchMedia("(min-width: 900px)");
    const measure = () => {
      if (!el || !desktop.matches || !el.clientHeight) { el?.style.removeProperty("--lab-row-h"); setSize((cur) => cur ?? HB_PAGE_SIZE); return; }
      const avail = el.clientHeight - HEAD_H;
      const n = rowsThatFit(el.clientHeight, HEAD_H, ROW_H);
      el.style.setProperty("--lab-row-h", `${Math.max(ROW_H, avail / n).toFixed(2)}px`);
      setSize((cur) => (cur === n ? cur : n));
    };
    measure();
    const ro = new ResizeObserver(() => measure());
    if (el) ro.observe(el);
    desktop.addEventListener("change", measure);
    return () => { ro.disconnect(); desktop.removeEventListener("change", measure); };
  }, []);

  useEffect(() => { const t = setTimeout(() => setQd(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    // เปิดจาก URL ที่มี page: คืนหน้านั้นครั้งเดียวหลังวัดจำนวนแถวเสร็จ ที่เหลือเปลี่ยนตัวกรอง/ขนาด = กลับหน้า 1
    if (restorePage.current !== null) { if (size !== null) { setPage(restorePage.current); restorePage.current = null; } return; }
    setPage(1);
  }, [tab, qd, date, size, sort, nolink]);
  useEffect(() => {
    if (restorePage.current !== null) return;
    const url = new URL(window.location.href);
    const set = (k: string, v: string | null) => { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); };
    set("tab", tab); set("page", page > 1 ? String(page) : null); set("q", qd || null);
    const def = HB_TAB_SORTS[tab][0];
    set("sort", def && sort.by !== def ? sort.by : null);
    set("dir", def && sort.dir !== HB_SORT_DEFAULT_DIR[sort.by] ? sort.dir : null);
    set("date", (tab === "wait" || tab === "vaccine") && date ? date : null);
    set("nolink", tab === "users" && nolink ? "1" : null);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [tab, page, qd, sort, date, nolink]);

  const shownKey = useRef("");
  const show = useCallback((j: ListData) => {
    setRows(j.rows ?? []);
    setRowsTab(parseHbTab(j.tab));
    setTotal(j.total ?? 0);
    setSummary(j.summary ?? null);
    if (j.fetchedAt !== undefined) setFetchedAt(j.fetchedAt ?? null);
  }, []);
  const loadBusy = useRef(false);
  /** quiet = โหลดตามรอบ: ไม่ทำให้ตารางจาง ไม่แย่งรอบที่คนกดเอง ล้มแล้วคงของเดิมไว้ */
  const load = useCallback(async (quiet = false) => {
    if (size === null || (quiet && loadBusy.current)) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    loadBusy.current = true;
    if (!quiet) setLoading(true);
    const p = new URLSearchParams({ tab, q: qd, page: String(page), size: String(size) });
    if (HB_TAB_SORTS[tab].includes(sort.by)) { p.set("sort", sort.by); p.set("dir", sort.dir); }
    if ((tab === "wait" || tab === "vaccine") && date) p.set("date", date);
    if (tab === "users" && nolink) p.set("nolink", "1");
    const key = `hb?${p}`;
    const snap = shownKey.current !== key ? snapshotOf<ListData>(key) : null;
    shownKey.current = key;
    if (snap) show(snap);
    const res = await fetch(`/api/health-book/staff?${p}`, { signal: ctrl.signal }).catch(() => null);
    if (ctrl.signal.aborted) return;
    const j = res?.ok ? await res.json().catch(() => null) : null;
    if (ctrl.signal.aborted) return;
    loadBusy.current = false;
    if (quiet && !j) return;
    setFailed(!j);
    if (j) {
      saveSnapshot(key, j);
      show(j);
      if (typeof j.page === "number" && j.page !== page) setPage(j.page);
    }
    setLoading(false);
  }, [tab, qd, page, date, size, sort, nolink, show]);
  useEffect(() => { load(); }, [load]);
  const liveTab = (tab === "wait" || tab === "vaccine") && (!date || date === today);
  // ตัวตั้งเวลาเรียก load ตัวล่าสุดเสมอ (หน้า/ตัวกรอง/ขนาดตารางเปลี่ยนแล้วต้องใช้ค่าใหม่)
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);
  const refreshBusy = useRef(false);
  const refresh = useCallback(async () => {
    if (refreshBusy.current) return;
    refreshBusy.current = true; setRefreshing(true);
    const r = await fetch("/api/health-book/staff/refresh", { method: "POST" }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    refreshBusy.current = false; setRefreshing(false);
    if (j?.fetchedAt) setFetchedAt(j.fetchedAt);
    if (j) void loadRef.current(true);
  }, []);
  useEffect(() => {
    if (!liveTab) return;
    refresh();
    // คนใหม่ / วิธีใช้จากหมอ / เครื่องอื่นพิมพ์แล้ว: รายการขึ้นเองทุก 15 วินาที · ดึงยาจาก iService ทุก 30 วินาที
    const stopList = everyVisible(() => void loadRef.current(true), 15_000);
    const stopHis = everyVisible(refresh, 30_000);
    return () => { stopList(); stopHis(); };
  }, [liveTab, refresh]);

  const pick = (t: HbStaffTab) => {
    if (t !== tab) { const by = HB_TAB_SORTS[t][0] ?? "active"; setSort({ by, dir: HB_SORT_DEFAULT_DIR[by] }); }
    setTab(t);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url);
  };
  const open = (hn: string, vn?: string) => {
    const path = `/health-book/${shortHn(hn)}`;
    try { sessionStorage.setItem("hb-from-list", path); } catch { /* ไม่มี storage */ }
    router.push(`${path}${vn ? `?vn=${encodeURIComponent(vn)}` : ""}`);
  };
  /** ยาใกล้หมด: ติดต่อคนไข้แล้ว (กดซ้ำ = ยกเลิก) */
  const contacted = async (r: RefillRow) => {
    setRows((cur) => cur.map((x) => ("endDate" in x && x.hn === r.hn ? { ...x, contactedAt: r.contactedAt ? null : new Date().toISOString() } : x)) as Row[]);
    const res = await fetch("/api/health-book/staff/refill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hn: r.hn, endDate: r.endDate, on: !r.contactedAt }) }).catch(() => null);
    if (!res?.ok) window.alert("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
    void loadRef.current(true);
  };
  const pageSize = size ?? HB_PAGE_SIZE;
  const startNo = (page - 1) * pageSize;
  const empty = !loading && !rows.length;
  const emptyText = failed ? "โหลดไม่สำเร็จ ลองใหม่อีกครั้ง" : rowsTab === "refill" ? "ไม่มีคนไข้ที่ยาใกล้หมด" : rowsTab === "wait" ? (date ? "ไม่มี visit ที่มียาในวันที่เลือก" : "ไม่มี visit ที่มียาใน 30 วันที่ผ่านมา") : rowsTab === "vaccine" ? (date ? "ไม่มี visit ที่มีวัคซีนในวันที่เลือก" : "ไม่มี visit ที่มีวัคซีนใน 30 วันที่ผ่านมา") : rowsTab === "users" ? (nolink ? "ทุกบัญชีผูก HN แล้ว" : "ยังไม่มีคนเปิดสมุด") : "ไม่มีรายการ";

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
              {t.label}{t.key === "wait" && summary?.waitMeds ? ` ${summary.waitMeds}` : t.key === "vaccine" && summary?.waitVax ? ` ${summary.waitVax}` : t.key === "refill" && summary?.refill ? ` ${summary.refill}` : ""}
            </button>
          ))}
        </div>
        <div className="m-page-body">
          {tab === "wait" && summary?.rxQuiet && <p className="small status-hint" style={{ margin: 0 }}>{RX_QUIET}</p>}
          {tab === "users" && <div><button type="button" aria-pressed={nolink} className={`btn small ${nolink ? "primary" : "ghost"}`} onClick={() => setNolink(!nolink)}>เฉพาะยังไม่ผูก HN</button></div>}
          <section className="m-card lab-m-list">
            {loading && !rows.length && <div className="muted small">กำลังโหลด…</div>}
            {empty && <div className="muted small">{emptyText}</div>}
            {rows.map((r, i) => <MobileItem key={"vn" in r ? r.vn : "uid" in r ? r.uid : r.hn} r={r} tab={rowsTab} no={startNo + i + 1} today={today} onOpen={open} onSelf={setSelfOpen} onPrint={(hn, vn) => setPrintFor({ hn, vn })} onContacted={contacted} />)}
          </section>
          <LabPager page={page} total={total} size={pageSize} loading={loading} onPage={setPage} label="แบ่งหน้าสมุดสุขภาพ" />
        </div>
      </div>

      {/* คอม */}
      <div className="lab-head">
        <div>
          <h1>สมุดสุขภาพ</h1>
          {tab === "wait" && summary?.rxQuiet
            ? <p className="small status-hint">{RX_QUIET}</p>
            : <p className="muted small">ยาและวัคซีนที่บันทึกจะแสดงในสมุดของคนไข้ทาง LINE ทันที · คนไข้ที่ไม่มี LINE บันทึกยาและพิมพ์ฉลากได้เหมือนกัน</p>}
        </div>
        {(tab === "wait" || tab === "vaccine") && <Refresh at={fetchedAt} busy={refreshing} onRefresh={refresh} />}
      </div>
      <div className="lab-cards">
        <button type="button" className={`card lab-card warn ${tab === "wait" ? "on" : ""}`} onClick={() => pick("wait")}>
          <span className="muted small">รอบันทึกยา (30 วัน)</span><b>{summary?.waitMeds ?? "–"}</b>
        </button>
        <button type="button" className={`card lab-card warn ${tab === "vaccine" ? "on" : ""}`} onClick={() => pick("vaccine")}>
          <span className="muted small">รอบันทึกวัคซีน (30 วัน)</span><b>{summary?.waitVax ?? "–"}</b>
        </button>
        <button type="button" className={`card lab-card warn ${tab === "refill" ? "on" : ""}`} onClick={() => pick("refill")}>
          <span className="muted small">ยาใกล้หมด รอติดต่อ</span><b>{summary?.refill ?? "–"}</b>
        </button>
        <button type="button" className={`card lab-card ${tab === "users" ? "on" : ""}`} onClick={() => pick("users")}>
          <span className="muted small">คนไข้ใช้สมุด</span><b>{summary ? summary.users.toLocaleString("th-TH") : "–"}</b>
        </button>
      </div>
      <div className="lab-toolbar">
        <div className="lab-tabs" role="tablist">
          {HB_STAFF_TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`btn small ${tab === t.key ? "primary" : "ghost"}`} onClick={() => pick(t.key)}>{t.label}</button>
          ))}
        </div>
        <div className="lab-filters">
          <label className="search-box lab-search"><Icon name="search" size={16} /><input type="search" aria-label="ค้นชื่อ / HN" placeholder="ค้นชื่อ / HN" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {tab === "users" && <button type="button" aria-pressed={nolink} className={`btn small ${nolink ? "primary" : "ghost"}`} onClick={() => setNolink(!nolink)}>เฉพาะยังไม่ผูก HN</button>}
          {(tab === "wait" || tab === "vaccine") && <label className="lab-date">วันที่<DateInput value={date} max={today} onChange={setDate} /></label>}
          {(tab === "wait" || tab === "vaccine") && date && <button type="button" className="link-btn small" onClick={() => setDate("")}>ดูทั้งหมด 30 วัน</button>}
        </div>
      </div>
      <section ref={listRef} className={`card lab-results-list ${loading && rows.length ? "lab-loading" : ""}`} aria-busy={loading}>
        {loading && !rows.length && <div className="muted small">กำลังโหลด…</div>}
        {empty && <div className="muted small">{emptyText}</div>}
        {rows.length > 0 && (
          <div className="report-table-wrap">
            <table className="report-table lab-table hb-fixed">
              <colgroup>{COL_WIDTHS[rowsTab].map((w, i) => <col key={i} style={{ width: typeof w === "number" ? `${w}%` : w }} />)}</colgroup>
              <thead><Head tab={rowsTab} sort={sort} onSort={pickSort} /></thead>
              <tbody>{rows.map((r, i) => <DeskRow key={"vn" in r ? r.vn : "uid" in r ? r.uid : r.hn} r={r} tab={rowsTab} no={startNo + i + 1} today={today} onOpen={open} onSelf={setSelfOpen} onPrint={(hn, vn) => setPrintFor({ hn, vn })} onContacted={contacted} />)}</tbody>
            </table>
          </div>
        )}
      </section>
      <LabPager page={page} total={total} size={pageSize} loading={loading} onPage={setPage} label="แบ่งหน้าสมุดสุขภาพ" />
      {printFor && <LabelDrawer hn={printFor.hn} source={{ vn: printFor.vn }} onPrinted={() => void load()} onClose={() => setPrintFor(null)} />}
      {selfOpen && <SelfDrawer id={selfOpen} canChat={canChat} onClose={() => setSelfOpen(null)} />}
    </div>
  );
}

/** เวลาที่ดึงยาจาก iService ล่าสุด + ปุ่มดึงทันที */
function Refresh({ at, busy, onRefresh }: { at: string | null; busy: boolean; onRefresh: () => void }) {
  const hm = at ? new Date(at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }) : null;
  return (
    <div className="hb-refresh">
      <span className="muted small">{busy ? "กำลังดึงยาจาก iService…" : hm ? `ยาจาก iService อัปเดต ${hm} น.` : "ยังไม่ได้ดึงยาวันนี้"}</span>
      <button type="button" className="btn small ghost" disabled={busy} onClick={onRefresh}><Icon name="reopen" size={14} />ดึงยาล่าสุด</button>
    </div>
  );
}

function Head({ tab, sort, onSort }: { tab: HbStaffTab; sort: { by: HbSort; dir: "asc" | "desc" }; onSort: (by: HbSort) => void }) {
  const cols: Record<HbStaffTab, (string | [string, HbSort])[]> = {
    wait: [["คนไข้", "name"], ["มาตรวจ", "date"], "แพทย์", "ยาใน iService", ["สมุด", "status"]],
    vaccine: [["คนไข้", "name"], ["มาตรวจ", "date"], "แพทย์", "วัคซีนใน iService", ["สมุด", "status"]],
    refill: [["คนไข้", "name"], ["ยาหมด", "end"], "เหลือ", "ยา", "สถานะ"],
    users: [["บัญชี LINE", "name"], "สมุดของ", ["ใช้ล่าสุด", "used"]],
    all: [["คนไข้", "name"], ["HN", "hn"], "บัญชี LINE", "ยาในสมุด", ["ใช้สมุดล่าสุด", "active"], ["ผูก LINE", "linked"]],
  };
  return (
    <tr>
      <th scope="col" className="lab-no-col">#</th>
      {cols[tab].map((c) => {
        if (typeof c === "string") return <th key={c} scope="col">{c}</th>;
        const [label, by] = c;
        const on = sort.by === by;
        return (
          <th key={label} scope="col" aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
            <button type="button" className={`hb-sort ${on ? "on" : ""}`} onClick={() => onSort(by)} title={`เรียงตาม${label}`}>
              {label}<span aria-hidden="true">{on ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}</span>
            </button>
          </th>
        );
      })}
      <th scope="col" className="lab-pdf-col"><span className="sr-only">ทำรายการ</span></th>
    </tr>
  );
}


function DeskRow({ r, tab, no, today, onOpen, onSelf, onPrint, onContacted }: { r: Row; tab: HbStaffTab; no: number; today: string; onOpen: (hn: string, vn?: string) => void; onSelf: (id: string) => void; onPrint: (hn: string, vn: string) => void; onContacted: (r: RefillRow) => void }) {
  const who = (name: string, hn?: string, noLine = false) => (
    <td className="lab-who" title={`${name}${hn ? ` · HN ${shortHn(hn)}` : ""}${noLine ? " · ไม่มี LINE" : ""}`}>
      {hn ? <button type="button" className="lab-open" onClick={(e) => { e.stopPropagation(); onOpen(hn); }}>{name}</button> : <b>{name}</b>}
      {hn && <span className="muted small"> · HN {shortHn(hn)}{noLine ? " · ไม่มี LINE" : ""}</span>}
    </td>
  );
  if (tab === "wait") {
    const w = r as WaitRow;
    return (
      <tr className="lab-click" onClick={() => onOpen(w.hn, w.vn)}>
        <td className="lab-no-col lab-no">{no}</td>
        {who(w.name, w.hn, w.line === false)}
        <td data-label="มาตรวจ" className="nowrap">{thDateShort(w.date, today)} {hhmm(w.time)}</td>
        <td data-label="แพทย์">{w.doctor ?? "–"}</td>
        <td data-label="ยาใน iService" className="hb-drugs" title={w.drugs.join(", ")}>{w.drugs.join(", ")}</td>
        <td data-label="สมุด"><span className="hb-books">{w.asked ? <span className="lab-chip wait">คนไข้ขอ {w.asked}</span> : null}<span className={`lab-chip ${w.skip && !w.review && !w.asked ? "" : reviewClass(w.review)}`}>{w.skip && !w.review && !w.asked ? "ไม่ต้องบันทึก" : reviewLabel(w.review)}</span></span></td>
        <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}>
          <button type="button" className={`btn small hb-act ${(w.review && (w.review.status === "none" || (w.review.printed && !w.review.relabel && !w.review.ehp))) || (w.skip && !w.asked) ? "ghost" : "primary"}`} onClick={() => (canPrintHere(w) ? onPrint(w.hn, w.vn) : onOpen(w.hn, w.vn))}>{waitAction(w)}</button>
        </td>
      </tr>
    );
  }
  if (tab === "refill") {
    const f = r as RefillRow;
    const [label, cls] = refillChip(f, today);
    return (
      <tr className="lab-click" onClick={() => onOpen(f.hn)}>
        <td className="lab-no-col lab-no">{no}</td>
        {who(f.name, f.hn, !f.line)}
        <td data-label="ยาหมด" className="nowrap">{thDateShort(f.endDate, today)}</td>
        <td data-label="เหลือ" className="nowrap">{refillText(f.daysLeft)}</td>
        <td data-label="ยา" className="hb-drugs" title={f.drugs.join(", ")}>{f.drugs.join(", ")}</td>
        <td data-label="สถานะ"><span className={`lab-chip ${cls}`}>{label}</span></td>
        <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}>
          <button type="button" className={`btn small hb-act ${f.contactedAt || f.appt ? "ghost" : "primary"}`} disabled={!!f.appt} onClick={() => onContacted(f)}>{f.contactedAt && !f.appt ? "ยกเลิก" : "ติดต่อแล้ว"}</button>
        </td>
      </tr>
    );
  }
  if (tab === "vaccine") {
    const v = r as VaxRow;
    return (
      <tr className="lab-click" onClick={() => onOpen(v.hn, v.vn)}>
        <td className="lab-no-col lab-no">{no}</td>
        {who(v.name, v.hn, v.line === false)}
        <td data-label="มาตรวจ" className="nowrap">{thDateShort(v.date, today)} {hhmm(v.time)}</td>
        <td data-label="แพทย์">{v.doctor ?? "–"}</td>
        <td data-label="วัคซีนใน iService" className="hb-drugs" title={v.vaccines.join(", ")}>{v.vaccines.join(", ")}</td>
        <td data-label="สมุด"><span className={`lab-chip ${vaxReviewClass(v.review)}`}>{vaxReviewLabel(v.review)}</span></td>
        <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}>
          <button type="button" className={`btn small hb-act ${v.review ? "ghost" : "primary"}`} onClick={() => onOpen(v.hn, v.vn)}>{v.review ? "แก้" : "บันทึกวัคซีน"}</button>
        </td>
      </tr>
    );
  }
  if (tab === "users") {
    const u = r as UserRow;
    const first = u.books[0];
    const go = () => { if (first?.hn) onOpen(first.hn); else if (first?.personId) onSelf(first.personId); };
    return (
      <tr className={first ? "lab-click" : undefined} onClick={go}>
        <td className="lab-no-col lab-no">{no}</td>
        <td className="lab-who"><span className="hb-who"><AvatarImg url={u.avatar} name={u.name ?? "?"} className="hb-line-av" size={28} span /><b>{u.name ?? "ไม่ทราบชื่อ LINE"}</b>{noHn(u) && <span className="lab-chip">ยังไม่ผูก HN</span>}</span></td>
        <td data-label="สมุดของ" onClick={(e) => e.stopPropagation()}>
          <span className="hb-books">{u.books.length ? u.books.map((b) => (
            <button key={b.hn ?? b.personId} type="button" className="link-btn" onClick={() => (b.hn ? onOpen(b.hn) : b.personId && onSelf(b.personId))}>{b.label}</button>
          )) : <span className="muted">ยังไม่มีสมุด</span>}</span>
        </td>
        <td data-label="ใช้ล่าสุด" className="nowrap">{whenShort(u.usedAt, today)}</td>
        <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}>{first && <button type="button" className="btn ghost small" onClick={go}>เปิดสมุด</button>}</td>
      </tr>
    );
  }
  const a = r as AllRow;
  return (
    <tr className="lab-click" onClick={() => onOpen(a.hn)}>
      <td className="lab-no-col lab-no">{no}</td>
      <td className="lab-who"><button type="button" className="lab-open" onClick={(e) => { e.stopPropagation(); onOpen(a.hn); }}>{a.name}</button></td>
      <td data-label="HN" className="nowrap">{shortHn(a.hn)}</td>
      <td data-label="บัญชี LINE">{a.accounts} บัญชี</td>
      <td data-label="ยาในสมุด">{a.meds ? `${a.meds} รายการ` : <span className="muted">–</span>}</td>
      <td data-label="ใช้สมุดล่าสุด" className="nowrap">{a.usedAt ? whenShort(a.usedAt, today) : <span className="muted">ยังไม่เคยใช้</span>}</td>
      <td data-label="ผูก LINE" className="nowrap">{whenShort(a.linkedAt, today)}</td>
      <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}><button type="button" className="btn ghost small" onClick={() => onOpen(a.hn)}>เปิดสมุด</button></td>
    </tr>
  );
}

function MobileItem({ r, tab, no, today, onOpen, onSelf, onPrint, onContacted }: { r: Row; tab: HbStaffTab; no: number; today: string; onOpen: (hn: string, vn?: string) => void; onSelf: (id: string) => void; onPrint: (hn: string, vn: string) => void; onContacted: (r: RefillRow) => void }) {
  if (tab === "refill") {
    const f = r as RefillRow;
    const [label, cls] = refillChip(f, today);
    return (
      <div className="lab-m-item" onClick={() => onOpen(f.hn)}>
        <div className="lab-m-top"><span className="lab-m-name"><span className="lab-no">{no}.</span> {f.name}<span className="muted"> · HN {shortHn(f.hn)}{f.line ? "" : " · ไม่มี LINE"}</span></span><span className="lab-m-date">{thDateShort(f.endDate, today)}</span></div>
        <div className="lab-m-meta"><span className={`lab-chip ${cls}`}>{label}</span><span className="muted hb-one">{refillText(f.daysLeft)} · {f.drugs.join(", ")}</span></div>
        {!f.appt && <button type="button" className="lab-m-btn" onClick={(e) => { e.stopPropagation(); onContacted(f); }}>{f.contactedAt ? "ยกเลิก" : "ติดต่อแล้ว"}</button>}
      </div>
    );
  }
  if (tab === "users") {
    const u = r as UserRow;
    const first = u.books[0];
    return (
      <div className="lab-m-item" onClick={() => { if (first?.hn) onOpen(first.hn); else if (first?.personId) onSelf(first.personId); }}>
        <div className="lab-m-top"><span className="lab-m-name"><span className="lab-no">{no}.</span> {u.name ?? "ไม่ทราบชื่อ LINE"}</span><span className="lab-m-date">{whenShort(u.usedAt, today)}</span></div>
        {(noHn(u) || u.books.length < 2) && <div className="lab-m-meta">{noHn(u) && <span className="lab-chip">ยังไม่ผูก HN</span>}{u.books.length < 2 && <span className="muted hb-one">{first?.label ?? "ยังไม่มีสมุด"}</span>}</div>}
        {u.books.length > 1 && u.books.map((b) => (
          <button key={b.hn ?? b.personId} type="button" className="lab-m-btn" onClick={(e) => { e.stopPropagation(); if (b.hn) onOpen(b.hn); else if (b.personId) onSelf(b.personId); }}><span className="hb-one">{b.label}</span></button>
        ))}
      </div>
    );
  }
  const hn = (r as WaitRow | VaxRow | AllRow).hn;
  const name = (r as WaitRow | VaxRow | AllRow).name;
  const w = tab === "wait" ? (r as WaitRow) : null;
  const v = tab === "vaccine" ? (r as VaxRow) : null;
  const a = tab === "all" ? (r as AllRow) : null;
  return (
    <div className="lab-m-item" onClick={() => onOpen(hn, w?.vn ?? v?.vn)}>
      <div className="lab-m-top">
        <span className="lab-m-name"><span className="lab-no">{no}.</span> {name}<span className="muted"> · HN {shortHn(hn)}{(w ?? v)?.line === false ? " · ไม่มี LINE" : ""}</span></span>
        <span className="lab-m-date">{w ? `${thDateShort(w.date, today)} ${hhmm(w.time)}` : v ? `${thDateShort(v.date, today)} ${hhmm(v.time)}` : a ? `${a.accounts} บัญชี` : ""}</span>
      </div>
      <div className="lab-m-meta">
        {w?.asked ? <span className="lab-chip wait">คนไข้ขอ {w.asked}</span> : null}
        {w && <span className={`lab-chip ${w.skip && !w.review && !w.asked ? "" : reviewClass(w.review)}`}>{w.skip && !w.review && !w.asked ? "ไม่ต้องบันทึก" : reviewLabel(w.review)}</span>}
        {v && <span className={`lab-chip ${vaxReviewClass(v.review)}`}>{vaxReviewLabel(v.review)}</span>}
        <span className="muted hb-one">{w ? w.drugs.join(", ") : v ? v.vaccines.join(", ") : a ? (a.meds ? `ยาในสมุด ${a.meds} รายการ` : "ยังไม่มียาในสมุด") : ""}</span>
      </div>
      {w && <button type="button" className="lab-m-btn" onClick={(e) => { e.stopPropagation(); if (canPrintHere(w)) onPrint(hn, w.vn); else onOpen(hn, w.vn); }}>{waitAction(w)}</button>}
      {v && <button type="button" className="lab-m-btn" onClick={(e) => { e.stopPropagation(); onOpen(hn, v.vn); }}>{v.review ? "แก้" : "บันทึกวัคซีน"}</button>}
    </div>
  );
}
