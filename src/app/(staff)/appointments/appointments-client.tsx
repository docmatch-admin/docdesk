"use client";

import { DateInput } from "@/components/date-input";
import { dmy } from "@/lib/date-format";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  bangkokToday, DELIVERY_LABEL, deliveryState, STATUS_LABEL, statusText, thaiShortDate, timeShort,
  type Appointment, type DeliveryState,
} from "@/lib/appointment-rules";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useLiveChannel } from "@/lib/use-live-channel";
import type { ChannelType } from "@/lib/types";
import { Icon } from "../icons";
import { AppointmentDrawer } from "./appointment-drawer";
import { channelName } from "./appointment-form";
import { shortHn } from "./appointment-draft";
import { NewAppointment } from "./new-appointment";
import { AppointmentsMobile } from "./appointments-mobile";
import { AttendancePanel } from "./attendance-panel";
import { saveSnapshot, snapshotOf } from "@/lib/snapshot";
import { LabPager } from "../lab-results/lab-results-client";

type Row = Appointment & { came_on?: string | null; came_dx?: string | null; channel: ChannelType | null; chat_name: string | null; series_total: number | null; reschedule_request?: { date: string; time_start: string; time_end: string } | null };
type Tab = "tomorrow" | "today" | "all";

// เรียงตามเวลา: วันนี้ → พรุ่งนี้ → ทั้งหมด
const TABS: [Tab, string][] = [["today", "วันนี้"], ["tomorrow", "พรุ่งนี้"], ["all", "ทั้งหมด"]];
const STATE_CLASS: Record<DeliveryState, string> = {
  reschedule: "appt-state reschedule", confirmed: "appt-state confirmed", failed: "appt-state call", no_chat: "appt-state call",
  sent: "appt-state sent", pending: "appt-state", closed: "appt-state",
};

interface ListResponse { rows: Row[]; counts: { total: number; mustCall: number; reschedule: number }; tabCounts?: Record<Tab, number>; total?: number; page?: number; pageSize?: number }

export function AppointmentsClient({ canOpenChat, isAdmin }: { canOpenChat: boolean; isAdmin: boolean }) {
  const sb = useMemo(() => supabaseBrowser(), []);
  // เปิดหน้ามาเห็นนัดวันนี้ก่อน (ปุ่มแรก)
  const [tab, setTab] = useState<Tab>("today");
  const [q, setQ] = useState("");
  // ว่าง = ไม่กรองวันที่ (แท็บทั้งหมดแสดงทุกนัด ใกล้ถึงก่อน แล้วต่อด้วยนัดที่ผ่านแล้ว)
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [purpose, setPurpose] = useState("");
  const [presets, setPresets] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState({ mustCall: 0, reschedule: 0, total: 0 });
  // นัดที่ AI รับไว้ในแชท ยังรอเจ้าหน้าที่ยืนยันลงนัด
  const [aiPending, setAiPending] = useState(0);
  useEffect(() => {
    if (!canOpenChat) return;
    const count = async () => {
      const { count: n } = await sb.from("bookings").select("id", { count: "exact", head: true }).eq("status", "ai_confirmed");
      setAiPending(n ?? 0);
    };
    count();
  }, [sb, canOpenChat]);
  const countAi = useCallback(async () => {
    const { count: n } = await sb.from("bookings").select("id", { count: "exact", head: true }).eq("status", "ai_confirmed");
    setAiPending(n ?? 0);
  }, [sb]);
  useLiveChannel(sb, canOpenChat ? "appointments-ai-bookings" : null,
    (ch) => ch.on("postgres_changes", { event: "*", schema: "public", table: "bookings" }, () => countAi()),
    () => countAi());
  const [tabCounts, setTabCounts] = useState<Record<Tab, number> | null>(null);
  // หน้าละ 30 นัด (เกินนี้กดหน้าถัดไป) · ลำดับหน้าชื่อเริ่ม 1 ใหม่ทุกหน้า
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(30);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  // กดป้าย ต้องโทร / ขอเลื่อน / ขาดนัด (แผงสรุป) → แท็บทั้งหมด กรองเฉพาะคิวนั้น (ลิงก์ /appointments?queue=call ก็ได้)
  const [queue, setQueue] = useState<"" | "call" | "reschedule" | "noshow">("");
  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get("queue");
    if (k === "call" || k === "reschedule" || k === "noshow") { setTab("all"); setQueue(k); }
  }, []);
  const openQueue = (k: "call" | "reschedule" | "noshow") => {
    setPurpose(""); setQ(""); setFrom(""); setTo(""); setStatus(""); setWithCancelled(false);
    setTab("all"); setQueue(k);
  };
  const [withCancelled, setWithCancelled] = useState(false);
  const [toast, setToast] = useState("");

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(""), 4000); };

  // ตาราง + แผงสรุปวางข้างกันตามแบบ: ต้องการ 1590px (รวมระยะขอบ ตารางมีคอลัมน์ลำดับ) ถ้าที่ไม่พอ ย่อทั้งหน้าให้พอดี (ไม่บีบตาราง)
  // ย่อได้ถึง 75% · แคบกว่านั้นแผงเป็นแถบเดียวเหนือตาราง
  const pageRef = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState({ on: false, zoom: 1 });
  useEffect(() => {
    const parent = pageRef.current?.parentElement;
    if (!parent) return;
    const NEED = 1590, MIN_ZOOM = 0.75;
    const fit = () => {
      const zoom = Math.min(1, parent.clientWidth / NEED);
      setSide(zoom >= MIN_ZOOM ? { on: true, zoom: Math.floor(zoom * 1000) / 1000 } : { on: false, zoom: 1 });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);
  // ย่อเฉพาะหัวหน้า + ตาราง/แผง (ไม่ย่อ drawer/ป๊อปอัปที่ลอยอยู่)
  const zoomStyle = side.zoom < 1 ? { zoom: side.zoom } : undefined;

  // แผงสรุปโหลดใหม่ตามรายการ (ติ๊กโทรแล้ว คนไข้มาแล้ว ฯลฯ)
  const [reloadKey, setReloadKey] = useState(0);
  const loadedOnce = useRef(false);
  const shownKey = useRef("");
  // จอใหญ่ไม่ต้องโหลดรายการของมือถือ (null = ยังไม่รู้ขนาดจอ)
  const [mobile, setMobile] = useState<boolean | null>(null);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 899px)");
    const on = () => setMobile(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  // แถวที่เพิ่งติ๊กโทรแล้วในมุมมองคิว (ขาดนัด/ต้องโทร) อยู่ที่เดิมจนกว่าจะเปลี่ยนตัวกรอง/หน้า ไม่หายและไม่เด้งกลับหน้าแรก
  const rowsRef = useRef<Row[]>([]);
  const keptRef = useRef(new Map<string, { row: Row; index: number }>());
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const load = useCallback(async () => {
    // ส่งตัวกรองทั้งหมดเสมอ badge ของแท็บทั้งหมดจะตรงกับที่เห็นเมื่อกดเข้าไป (q/วัน/สถานะ มีผลเฉพาะแท็บทั้งหมด)
    const p = new URLSearchParams({ tab });
    if (purpose) p.set("purpose", purpose);
    if (status) p.set("status", status);
    if (withCancelled) p.set("include_cancelled", "1");
    if (q.trim()) p.set("q", q.trim());
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (tab === "all" && queue) p.set("queue", queue);
    p.set("page", String(page));
    // โหลดซ้ำเงียบๆ เมื่อมีรายการอยู่แล้ว (ไม่ให้ตารางกะพริบ/เลื่อนหาย)
    const key = `appointments?${p}`;
    // เคยเปิดรายการนี้แล้ว: เห็นของล่าสุดทันที แล้วค่อยทับด้วยข้อมูลใหม่
    const snap = shownKey.current !== key ? snapshotOf<ListResponse>(key) : null;
    shownKey.current = key;
    if (snap) { rowsRef.current = snap.rows; setRows(snap.rows); setCounts(snap.counts); if (snap.tabCounts) setTabCounts(snap.tabCounts); setTotal(snap.total ?? 0); if (snap.pageSize) setPageSize(snap.pageSize); }
    if (!rowsRef.current.length) setLoading(true);
    const res = await fetch(`/api/appointments?${p}`).finally(() => setLoading(false));
    if (!res.ok) return;
    const j = (await res.json()) as ListResponse;
    saveSnapshot(key, j);
    // เปลี่ยนตัวกรองไปแล้วระหว่างรอ: ผลเก่าไม่ทับของใหม่
    if (shownKey.current !== key) return;
    let list = j.rows;
    if (keptRef.current.size) {
      list = [...list];
      const at = new Map(list.map((r, i) => [r.id, i]));
      for (const [id, k] of keptRef.current) {
        const i = at.get(id);
        if (i === undefined) list.splice(Math.min(k.index, list.length), 0, k.row);
        else list[i] = { ...list[i], called_at: list[i].called_at ?? k.row.called_at };
      }
    }
    setRows(list);
    setCounts(j.counts);
    if (j.tabCounts) setTabCounts(j.tabCounts);
    setTotal(j.total ?? 0);
    if (j.pageSize) setPageSize(j.pageSize);
    if (j.page && j.page !== page) setPage(j.page);
    // ครั้งแรกแผงสรุปโหลดเองพร้อมกันอยู่แล้ว
    if (loadedOnce.current) setReloadKey((n) => n + 1);
    loadedOnce.current = true;
  }, [tab, q, from, to, purpose, status, withCancelled, queue, page]);
  // เปลี่ยนแท็บ/ตัวกรอง → กลับหน้า 1
  useEffect(() => { setPage(1); }, [tab, q, from, to, purpose, status, withCancelled, queue]);
  useEffect(() => { keptRef.current.clear(); }, [tab, q, from, to, purpose, status, withCancelled, queue, page]);

  const queueOn = tab === "all" && !!queue;
  const filtered = !!purpose || (tab === "all" && (!!q.trim() || !!from || !!to || !!status || withCancelled || !!queue));
  const clearFilters = () => { setPurpose(""); setQ(""); setFrom(""); setTo(""); setStatus(""); setWithCancelled(false); setQueue(""); };
  const shownTotal = total;

  useEffect(() => {
    fetch("/api/appointments/form-data").then((r) => (r.ok ? r.json() : null)).then((j) => j && setPresets(j.presets)).catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  // คนไข้กดยืนยัน/ขอเลื่อน หรือเจ้าหน้าที่คนอื่นติ๊กโทรแล้ว เห็นทันที
  useLiveChannel(sb, "appointments-page",
    (ch) => ch.on("postgres_changes", { event: "*", schema: "public", table: "appointments" }, () => load()),
    () => load());

  async function patch(id: string, body: unknown) {
    const called = (body as { called?: boolean }).called;
    if (typeof called === "boolean") {
      // อัปเดตในหน้าทันที (ไม่รอโหลดใหม่) และเก็บแถวไว้ที่เดิมในมุมมองคิว
      const at = rows.findIndex((r) => r.id === id);
      if (at >= 0) {
        const next = { ...rows[at], called_at: called ? new Date().toISOString() : null };
        if (queue) keptRef.current.set(id, { row: next, index: at });
        setRows((rs) => rs.map((r) => (r.id === id ? next : r)));
      }
    }
    const res = await fetch(`/api/appointments/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) { keptRef.current.delete(id); flash((await res.json().catch(() => ({}))).error ?? "บันทึกไม่สำเร็จ"); }
    load();
  }

  return (
    <div ref={pageRef} className={`page appt-page ${side.on ? "appt-side" : ""}`}>
      {aiPending > 0 && (
        <Link className="appt-ai-banner" href="/bookings">
          <b>AI รับนัดไว้ {aiPending} รายการ รอยืนยัน</b>
          <span>กดเพื่อตรวจและยืนยันลงนัด →</span>
        </Link>
      )}
      {/* มือถือ: แถบวัน + รายการแยกช่วงเวลา (จอใหญ่ซ่อน) */}
      {mobile && <AppointmentsMobile counts={counts} onCreate={() => setCreating(true)} onOpen={setOpenId}
        onCalled={(id, called) => patch(id, { called })} />}
      <header className="appt-header appt-desktop" style={zoomStyle}>
        <div className="appt-title">
          <h1>นัดหมาย</h1>
          {counts.mustCall > 0 && <button type="button" className={`chip red appt-queue-chip ${queueOn && queue === "call" ? "on" : ""}`} onClick={() => openQueue("call")} title="ดูรายการที่ต้องโทร">ต้องโทร {counts.mustCall}</button>}
          {counts.reschedule > 0 && <button type="button" className={`chip orange appt-queue-chip ${queueOn && queue === "reschedule" ? "on" : ""}`} onClick={() => openQueue("reschedule")} title="ดูรายการที่ขอเลื่อน">ขอเลื่อน {counts.reschedule}</button>}
        </div>
        <div className="appt-actions-top">
          {canOpenChat && <Link className="btn outline" href="/bookings">นัดที่ AI รับไว้{aiPending > 0 && <b className="badge red">{aiPending}</b>}</Link>}
          <button className="btn primary" onClick={() => setCreating(true)} disabled={creating}>+ ทำนัดใหม่</button>
        </div>
      </header>

      {creating && <NewAppointment onClose={() => setCreating(false)} />}
      {isAdmin && <HnMatches onChanged={load} onMessage={flash} />}

      <div className="appt-body appt-desktop" style={zoomStyle}>
      <section className="card appt-list-card">
        <div className="appt-toolbar">
          <div className="segmented" role="tablist" aria-label="ช่วงวันนัด">
            {TABS.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => { setTab(k); setQueue(""); }}>
                {label}{tabCounts && <span className="seg-badge">{tabCounts[k]}</span>}
              </button>
            ))}
          </div>
          <select className="appt-purpose-filter" aria-label="กรองตามเหตุผลนัด" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            <option value="">ทุกเหตุผลนัด</option>
            {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="none">ไม่ได้เลือก preset</option>
          </select>
          {tab === "all" && (
            <div className="appt-filters">
              <label className="search-box">
                <Icon name="search" size={16} />
                <input type="search" aria-label="ค้นหานัด" placeholder="ชื่อ / HN / เบอร์" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              <label className="raw small">ตั้งแต่<DateInput value={from} onChange={setFrom} /></label>
              <label className="raw small">ถึง<DateInput value={to} onChange={setTo} /></label>
              <select aria-label="กรองตามสถานะ" className="appt-purpose-filter" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">ทุกสถานะ (รวมมาแล้ว/ไม่มา)</option>
                {(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
              </select>
              <label className="raw small" title="นัดที่ยกเลิกซ่อนอยู่ ลบถาวรเมื่อเลยวันนัดตามระยะเก็บ (ตั้งค่า → ทีมและระบบ)">
                <input type="checkbox" checked={withCancelled || status === "cancelled"} disabled={status === "cancelled"} onChange={(e) => setWithCancelled(e.target.checked)} /> รวมยกเลิก
              </label>
            </div>
          )}
        </div>
        {filtered && rows.length > 0 && (
          <div className="appt-filter-note small muted">{queueOn ? (queue === "call" ? "กำลังดู: ต้องโทร" : queue === "noshow" ? "กำลังดู: ขาดนัด ยังไม่ได้โทร (30 วัน)" : "กำลังดู: ขอเลื่อน") : "กรองอยู่"} · พบ {shownTotal.toLocaleString("th-TH")} นัด <button type="button" className="link-btn" onClick={clearFilters}>ล้างตัวกรอง</button></div>
        )}
        {rows.length === 0 && (
          <div className="appt-empty-state">
            <Icon name="calendar" size={32} />
            {filtered ? (
              <>
                <p>ไม่พบนัดตามเงื่อนไข · <button type="button" className="link-btn" onClick={clearFilters}>ล้างตัวกรอง</button></p>
                <button className="btn outline" onClick={clearFilters}>ล้างตัวกรองทั้งหมด</button>
              </>
            ) : (
              <>
                <p>{tab === "tomorrow" ? "ยังไม่มีนัดพรุ่งนี้" : tab === "today" ? "ยังไม่มีนัดวันนี้" : "ยังไม่มีนัด"}</p>
                {!creating && <button className="btn primary" onClick={() => setCreating(true)}>+ ทำนัดใหม่</button>}
              </>
            )}
          </div>
        )}
        {rows.length > 0 && (
          <div className="report-table-wrap">
            <table className="report-table appt-table">
              <thead>
                <tr>
                  <th scope="col" className="appt-no-cell">ลำดับ</th>
                  {tab === "all" && <th scope="col">วัน</th>}
                  <th scope="col">เวลา</th><th scope="col" className="appt-name-cell">ชื่อ</th><th scope="col">HN</th><th scope="col">เบอร์</th>
                  <th scope="col" className="appt-purpose-cell">เหตุผลนัด</th><th scope="col">ช่องทาง</th><th scope="col">สถานะ</th><th scope="col">โทรแล้ว</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const state = deliveryState(r);
                  const open = state !== "closed";
                  return (
                    <tr key={r.id} className={`appt-row ${open ? "" : "appt-closed"} ${r.status === "cancelled" ? "appt-cancelled" : ""} ${r.status === "attended" ? "appt-attended" : ""} ${openId === r.id ? "selected" : ""} ${queue && keptRef.current.has(r.id) ? "appt-row-kept" : ""}`}
                      onClick={() => setOpenId(r.id)} tabIndex={0} aria-label={`ดูรายละเอียดนัด ${r.patient_name}`}
                      onKeyDown={(e) => { if (e.key === "Enter") setOpenId(r.id); }}>
                      <td className="appt-no-cell">{i + 1}</td>
                      {tab === "all" && <td>{thaiShortDate(r.appoint_date)}</td>}
                      <td className="appt-time-cell">{timeShort(r)}</td>
                      <td className="appt-name-cell" title={r.patient_name}>{r.status === "attended" && <span className="appt-done-mark" aria-hidden="true">✓ </span>}{r.patient_name}</td>
                      <td className="appt-hn">{r.hn ? shortHn(r.hn) : "–"}</td>
                      <td className="appt-hn">{r.phone ? <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} onClick={(e) => e.stopPropagation()}>{r.phone}</a> : "–"}</td>
                      <td className="appt-purpose-cell" title={r.purpose_text ?? undefined}>
                        {r.telemed_id && <span className="chip tiny tele">ออนไลน์</span>} {r.purpose_text ?? <span className="muted">–</span>}
                        {r.series_id && r.series_total && <span className="muted"> · {r.series_label ?? "นัด"} {r.series_seq}/{r.series_total}</span>}
                      </td>
                      <td>
                        {r.channel
                          ? <span className={`chip ch-${r.channel}`} title={r.chat_name ? `แจ้งเตือนทาง ${channelName(r.channel)}: ${r.chat_name}` : undefined}>{channelName(r.channel)}</span>
                          : <span className="muted small">ไม่มีแชท</span>}
                      </td>
                      <td>
                        {r.status === "attended" && r.arrived_time
                          ? <span className="appt-state confirmed">มาแล้ว {r.arrived_time}</span>
                          : <>{r.came_on && <span className="appt-came" title={r.came_dx ?? undefined}>{r.came_on < r.appoint_date ? "มาก่อนนัด" : "มาคลินิก"} {dmy(r.came_on)}{r.came_dx ? ` · ${r.came_dx}` : ""}</span>}<span className={state === "closed" ? `appt-state closed status-${r.status}` : STATE_CLASS[state]} title={r.last_send_error ?? undefined}>{state === "closed" ? statusText(r) : r.reschedule_request ? `ขอเลื่อน → ${thaiShortDate(r.reschedule_request.date).replace(/ \d{2}$/, "")} ${r.reschedule_request.time_start}` : DELIVERY_LABEL[state]}</span></>}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`โทรหา ${r.patient_name} แล้ว`} checked={!!r.called_at} disabled={!open && r.status !== "no_show"}
                          onChange={(e) => patch(r.id, { called: e.target.checked })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {/* ตัวแบ่งหน้าแสดงเสมอ (ปุ่มจางเมื่อกดไม่ได้) แบบหน้าผลแล็บ */}
        {rows.length > 0 && (
          <LabPager page={page} total={total} size={pageSize} loading={loading} label="แบ่งหน้านัดหมาย" unit="นัด"
            onPage={(p) => { setPage(p); window.scrollTo({ top: 0 }); }} />
        )}
      </section>
      <AttendancePanel reloadKey={reloadKey} onShowMissed={() => openQueue("noshow")} onOpen={setOpenId} />
      </div>
      {openId && (
        <AppointmentDrawer id={openId} canOpenChat={canOpenChat} isAdmin={isAdmin} onClose={() => setOpenId(null)}
          onChanged={(m) => { if (m) flash(m); load(); }} />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

interface HnMatch {
  id: string; hn: string; his_name: string | null; matched_by: "name" | "name_phone";
  appointment: { id: string; patient_name: string; phone: string | null; appoint_date: string; conversation_id: string | null } | null;
}

/** คนไข้ใหม่ที่นัดจากแชทมาตรวจแล้ว ระบบเจอ visit ที่ชื่อตรง ให้แอดมินยืนยันผูก HN */
function HnMatches({ onChanged, onMessage }: { onChanged: () => void; onMessage: (m: string) => void }) {
  const [rows, setRows] = useState<HnMatch[]>([]);
  const load = useCallback(async () => {
    const r = await fetch("/api/appointments/hn-matches");
    if (r.ok) setRows((await r.json()).matches as HnMatch[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function decide(id: string, accept: boolean) {
    const r = await fetch(`/api/appointments/hn-matches/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accept }) });
    const j = await r.json().catch(() => ({}));
    onMessage(r.ok ? (accept ? "ผูก HN กับแชทแล้ว · นัดเป็นมาตามนัด" : "ปฏิเสธการจับคู่แล้ว") : j.error ?? "บันทึกไม่สำเร็จ");
    load();
    onChanged();
  }

  if (!rows.length) return null;
  return (
    <section className="card appt-matches">
      <h3>รอยืนยันการจับคู่ HN ({rows.length})</h3>
      <p className="muted small">คนไข้ใหม่ที่นัดจากแชทมาตรวจแล้ว ระบบพบ visit ที่ชื่อตรงกัน ยืนยันแล้วแชทจะแสดงชื่อจริง · HN และนัดเป็น "มาตามนัด"</p>
      {rows.map((m) => (
        <div key={m.id} className="appt-match-row">
          <div className="appt-match-info">
            <b>{m.appointment?.patient_name ?? "–"}</b>
            <span className="muted small">{m.appointment?.phone ?? "ไม่มีเบอร์"} · นัด {m.appointment ? thaiShortDate(m.appointment.appoint_date) : "–"}</span>
          </div>
          <span className="appt-match-arrow" aria-hidden="true">→</span>
          <div className="appt-match-info">
            <b>{m.his_name ?? "–"}</b>
            <span className="muted small">HN {shortHn(m.hn)} · {m.matched_by === "name_phone" ? "ชื่อและเบอร์ตรง" : "ชื่อตรง (เบอร์ยังไม่ยืนยัน)"}</span>
          </div>
          <div className="appt-match-actions">
            <button className="btn primary small" onClick={() => decide(m.id, true)}>ยืนยันผูก HN</button>
            <button className="btn ghost small" onClick={() => decide(m.id, false)}>ไม่ใช่คนนี้</button>
          </div>
        </div>
      ))}
    </section>
  );
}
