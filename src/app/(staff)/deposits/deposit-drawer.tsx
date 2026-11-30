"use client";

import { useEffect, useState } from "react";
import { thaiFullDate } from "@/lib/appointment-rules";
import { bahtText, DEPOSIT_STATUS_LABEL, formatBaht, type Deposit, type SlipReading } from "@/lib/deposit-rules";
import { Icon } from "../icons";

/** datetime-local (เวลาไทย) ↔ ISO */
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
const fromLocalInput = (v: string) => (v ? new Date(`${v}:00+07:00`).toISOString() : null);
export const depositDateTime = (iso: string | null) => iso
  ? new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) + " น."
  : "–";

export interface DepositDefaults {
  conversationId?: string | null; slipMessageId?: string | null; appointmentId?: string | null;
  customer_name?: string | null; hn?: string | null; phone?: string | null; service?: string | null; appoint_date?: string | null;
}

const EVENT_LABEL: Record<string, string> = { issued: "ออกใบ", sent: "ส่งให้ลูกค้าในแชท", moved: "โยกวันนัด", refunded: "คืนเงิน", used: "หักในใบเสร็จ", released: "ใบเสร็จถูกยกเลิก คืนสถานะค้าง" };

/**
 * แผงขวา ใบรับเงินมัดจำ: ออกใบใหม่ (จากสลิปในแชท หรือกรอกเอง) / ดูใบเดิม · ไม่เปลี่ยนหน้า งานค้างในแชทไม่หาย
 * ยืนยันได้เมื่อเจ้าหน้าที่ติ๊กว่าตรวจกับแอปธนาคารแล้ว (AI อ่านสลิปให้ แต่ไม่ยืนยันว่าเงินเข้าจริง)
 */
export function DepositDrawer({ id, defaults, isAdmin, onClose, onChanged }: {
  id?: string | null; defaults?: DepositDefaults; isAdmin: boolean; onClose: () => void; onChanged?: (msg: string) => void;
}) {
  const [viewId, setViewId] = useState<string | null>(id ?? null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="drawer-overlay" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="ใบรับเงินมัดจำ" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>{viewId ? "ใบรับเงินมัดจำ" : "ออกใบรับเงินมัดจำ"}</h2>
          <button type="button" className="icon-btn" aria-label="ปิด" onClick={onClose}><Icon name="x" /></button>
        </header>
        <div className="drawer-body">
          {viewId
            ? <DepositView id={viewId} isAdmin={isAdmin} onChanged={onChanged} />
            : <DepositForm defaults={defaults ?? {}} onIssued={(d, msg) => { onChanged?.(msg); setViewId(d.id); }} onOpen={setViewId} />}
        </div>
      </aside>
    </div>
  );
}

function DepositForm({ defaults: d, onIssued, onOpen }: { defaults: DepositDefaults; onIssued: (d: Deposit, msg: string) => void; onOpen: (id: string) => void }) {
  const [f, setF] = useState({
    customer_name: d.customer_name ?? "", hn: d.hn ?? "", phone: d.phone ?? "", service: d.service ?? "", appoint_date: d.appoint_date ?? "",
    amount: "", paid_at: "", payer_name: "", bank: "", slip_ref: "", note: "",
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [reading, setReading] = useState(!!d.slipMessageId);
  const [readNote, setReadNote] = useState("");
  const [dup, setDup] = useState<{ id: string; receipt_no: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const [send, setSend] = useState(!!d.conversationId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!d.slipMessageId) return;
    let alive = true;
    fetch("/api/deposits/read-slip", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId: d.slipMessageId }) })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { reading?: SlipReading & { duplicate: { id: string; receipt_no: string } | null }; error?: string };
        if (!alive) return;
        const s = j.reading;
        if (!r.ok || !s) return setReadNote(j.error || "อ่านสลิปไม่สำเร็จ กรอกเอง");
        if (s.duplicate) setDup(s.duplicate);
        if (!s.is_slip) setReadNote("รูปนี้ไม่น่าใช่สลิปโอนเงิน ตรวจอีกครั้ง");
        else if (s.amount == null || !s.paid_at) setReadNote("AI อ่านได้ไม่ครบ กรอกช่องที่ว่างเอง");
        else setReadNote("AI อ่านจากสลิปแล้ว ตรวจทุกช่องก่อนยืนยัน");
        setF((x) => ({
          ...x, amount: s.amount != null ? String(s.amount) : x.amount, paid_at: toLocalInput(s.paid_at) || x.paid_at,
          payer_name: s.payer_name ?? x.payer_name, bank: s.bank ?? x.bank, slip_ref: s.slip_ref ?? x.slip_ref,
          customer_name: x.customer_name || s.payer_name || "",
        }));
      })
      .catch(() => alive && setReadNote("อ่านสลิปไม่สำเร็จ กรอกเอง"))
      .finally(() => alive && setReading(false));
    return () => { alive = false; };
  }, [d.slipMessageId]);

  const amount = Number(f.amount.replace(/[,\s]/g, ""));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    const r = await fetch("/api/deposits", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...f, amount, paid_at: fromLocalInput(f.paid_at), appoint_date: f.appoint_date || null,
        conversationId: d.conversationId ?? null, slipMessageId: d.slipMessageId ?? null, appointmentId: d.appointmentId ?? null, send,
      }),
    }).catch(() => null);
    setBusy(false);
    const j = (await r?.json().catch(() => ({}))) as { deposit?: Deposit; sent?: boolean; sendError?: string; error?: string; existing?: { id: string; receipt_no: string } | null };
    if (!r?.ok || !j.deposit) {
      if (j.existing) setDup(j.existing);
      return setErr(j.error || "ออกใบไม่สำเร็จ");
    }
    const msg = `ออกใบรับมัดจำ ${j.deposit.receipt_no} แล้ว${send ? (j.sent ? " · ส่งให้ลูกค้าแล้ว" : ` · ส่งไม่สำเร็จ: ${j.sendError ?? ""}`) : ""}`;
    onIssued(j.deposit, msg);
  }

  return (
    <form className="appt-form" onSubmit={submit}>
      {reading && <div className="muted small">AI กำลังอ่านสลิป…</div>}
      {!reading && readNote && <div className="muted small">{readNote}</div>}
      {dup && (
        <div className="dep-dup" role="alert">
          สลิปนี้ออกใบไปแล้ว ({dup.receipt_no}) <button type="button" className="link-btn" onClick={() => onOpen(dup.id)}>เปิดใบเดิม</button>
        </div>
      )}
      <div className="appt-grid">
        <label className="span2">ยอดเงิน (บาท)<input required inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} autoComplete="off" /></label>
        <label className="span2">วันเวลาที่โอน<input required type="datetime-local" value={f.paid_at} onChange={(e) => set({ paid_at: e.target.value })} /></label>
        {amount > 0 && <div className="span4 muted small">({bahtText(amount)})</div>}
        <label className="span2">ชื่อผู้โอน<input value={f.payer_name} onChange={(e) => set({ payer_name: e.target.value })} autoComplete="off" /></label>
        <label>ธนาคาร<input value={f.bank} onChange={(e) => set({ bank: e.target.value })} autoComplete="off" /></label>
        <label>เลขอ้างอิง<input value={f.slip_ref} onChange={(e) => set({ slip_ref: e.target.value })} autoComplete="off" /></label>
        <label className="span2">ชื่อลูกค้า (ในใบ)<input required value={f.customer_name} onChange={(e) => set({ customer_name: e.target.value })} autoComplete="off" /></label>
        <label>HN<input value={f.hn} onChange={(e) => set({ hn: e.target.value })} inputMode="numeric" autoComplete="off" /></label>
        <label>เบอร์โทร<input value={f.phone} onChange={(e) => set({ phone: e.target.value })} inputMode="tel" autoComplete="off" /></label>
        <label className="span2">บริการที่จอง<input value={f.service} onChange={(e) => set({ service: e.target.value })} autoComplete="off" /></label>
        <label className="span2">วันนัด<input type="date" value={f.appoint_date} onChange={(e) => set({ appoint_date: e.target.value })} /></label>
        <label className="span4">หมายเหตุ<input value={f.note} onChange={(e) => set({ note: e.target.value })} autoComplete="off" /></label>
      </div>
      <label className="raw dep-check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> ตรวจในแอปธนาคาร/ถุงเงินแล้ว เงินเข้าจริงตามยอดนี้</label>
      {d.conversationId && <label className="raw dep-check"><input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} /> ส่งใบรับเงินให้ลูกค้าในแชทนี้</label>}
      {err && <div className="error small" role="alert">{err}</div>}
      <div className="drawer-actions">
        <button className="btn primary" disabled={busy || reading || !checked || !!dup}>{busy ? "กำลังออกใบ…" : "ออกใบรับมัดจำ"}</button>
      </div>
    </form>
  );
}

function DepositView({ id, isAdmin, onChanged }: { id: string; isAdmin: boolean; onChanged?: (msg: string) => void }) {
  const [data, setData] = useState<{ deposit: Deposit; events: { kind: string; staff_id: string | null; detail: Record<string, unknown> | null; created_at: string }[]; publicUrl: string; staffNames: Record<string, string> } | null>(null);
  const [mode, setMode] = useState<"view" | "move" | "refund">("view");
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = () => fetch(`/api/deposits/${id}`, { cache: "no-store" }).then((r) => r.json()).then((j) => { setData(j.deposit ? j : null); setDate(j.deposit?.appoint_date ?? ""); }).catch(() => setErr("โหลดไม่สำเร็จ"));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(path: string, body: Record<string, unknown>, msg: string) {
    setErr(""); setBusy(true);
    const r = await fetch(`/api/deposits/${id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    if (!r?.ok) return setErr(j.error || "ไม่สำเร็จ");
    setMode("view"); onChanged?.(msg); load();
  }

  if (!data) return <div className="muted">{err || "กำลังโหลด…"}</div>;
  const d = data.deposit;
  const who = (sid: string | null) => (sid && data.staffNames[sid]) || "–";
  return (
    <div className="dep-view">
      <div className="drawer-summary">
        <div className="drawer-name">{d.receipt_no} <span className={`dep-status ${d.status}`}>{DEPOSIT_STATUS_LABEL[d.status]}</span></div>
        <div className="dep-amount">{formatBaht(d.amount)} บาท <span className="muted small">({bahtText(d.amount)})</span></div>
      </div>
      <dl className="dep-dl">
        <dt>ลูกค้า</dt><dd>{d.customer_name}{d.hn ? ` · HN ${d.hn.replace(/^0+(?=\d)/, "")}` : ""}{d.phone ? ` · ${d.phone}` : ""}</dd>
        <dt>บริการ</dt><dd>{d.service || "–"}</dd>
        <dt>วันนัด</dt><dd>{d.appoint_date ? thaiFullDate(d.appoint_date) : "–"}</dd>
        <dt>โอนเมื่อ</dt><dd>{depositDateTime(d.paid_at)}{d.bank ? ` · ${d.bank}` : ""}</dd>
        <dt>ผู้โอน</dt><dd>{d.payer_name || "–"}{d.slip_ref ? ` · อ้างอิง ${d.slip_ref}` : ""}</dd>
        {d.status === "used" && <><dt>หักในใบเสร็จ</dt><dd>{d.used_receipt_no} · {depositDateTime(d.used_at)}</dd></>}
        {d.status === "refunded" && <><dt>คืนเงิน</dt><dd>{depositDateTime(d.refunded_at)} · {d.refund_reason} · {who(d.refunded_by)}</dd></>}
        {d.note && <><dt>หมายเหตุ</dt><dd>{d.note}</dd></>}
        <dt>ออกโดย</dt><dd>{who(d.issued_by)} · {depositDateTime(d.created_at)}</dd>
      </dl>

      <div className="drawer-actions deposit-actions">
        <a className="btn primary" href={`${data.publicUrl}?print=1`} target="_blank" rel="noreferrer">พิมพ์ใบรับเงิน</a>
        <button type="button" className="btn outline" onClick={() => { navigator.clipboard?.writeText(data.publicUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}</button>
        <button type="button" className="btn outline" disabled={d.status !== "open"} title={d.status !== "open" ? "โยกได้เฉพาะมัดจำที่ค้างอยู่" : "ลูกค้าเลื่อนนัด มัดจำยังค้างอยู่"} onClick={() => setMode("move")}>โยกไปนัดใหม่</button>
        <button type="button" className="btn outline danger" disabled={d.status !== "open" || !isAdmin} title={!isAdmin ? "คืนเงินได้เฉพาะ admin" : d.status !== "open" ? "คืนเงินได้เฉพาะมัดจำที่ค้างอยู่" : "คืนเงินให้ลูกค้า"} onClick={() => setMode("refund")}>คืนเงิน</button>
      </div>

      {mode === "move" && (
        <form className="appt-form" onSubmit={(e) => { e.preventDefault(); post("move", { appoint_date: date || null }, "โยกวันนัดแล้ว"); }}>
          <div className="appt-grid"><label className="span2">วันนัดใหม่<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label></div>
          <div className="drawer-actions"><button className="btn primary" disabled={busy}>บันทึก</button><button type="button" className="btn ghost" onClick={() => setMode("view")}>ยกเลิก</button></div>
        </form>
      )}
      {mode === "refund" && (
        <form className="appt-form" onSubmit={(e) => { e.preventDefault(); post("refund", { reason }, `คืนเงิน ${d.receipt_no} แล้ว`); }}>
          <div className="appt-grid"><label className="span4">เหตุผลการคืนเงิน<input required value={reason} onChange={(e) => setReason(e.target.value)} autoComplete="off" /></label></div>
          <div className="muted small">โอนคืนให้ลูกค้าเองในแอปธนาคาร แล้วกดยืนยัน · เลขที่ใบนี้ยังอยู่ สถานะเปลี่ยนเป็นคืนเงินแล้ว</div>
          <div className="drawer-actions"><button className="btn danger-solid" disabled={busy || !reason.trim()}>ยืนยันคืนเงิน</button><button type="button" className="btn ghost" onClick={() => setMode("view")}>ยกเลิก</button></div>
        </form>
      )}
      {err && <div className="error small" role="alert">{err}</div>}

      <h3 className="side-title">ประวัติ</h3>
      <ul className="dep-events">
        {data.events.map((e, i) => <li key={i}><span>{EVENT_LABEL[e.kind] ?? e.kind}{e.kind === "used" && e.detail?.receipt_no ? ` ${String(e.detail.receipt_no)}` : ""}</span><span className="muted small">{e.staff_id ? `${who(e.staff_id)} · ` : ""}{depositDateTime(e.created_at)}</span></li>)}
      </ul>
    </div>
  );
}
