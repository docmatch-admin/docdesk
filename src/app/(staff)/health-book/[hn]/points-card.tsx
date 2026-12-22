"use client";
// แต้มสุขภาพของคนไข้ (ฝั่งเจ้าหน้าที่): ยอด · ติ๊กโรคเรื้อรัง · ตรวจตา/เท้า · ปรับแต้ม · รหัสที่ยังไม่ใช้
import { useCallback, useEffect, useState } from "react";
import type { StaffPoints } from "@/lib/health-points";

const dmy = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${String(Number(d.slice(0, 4)) + 543).slice(2)}`;
const n = (v: number) => v.toLocaleString("en-US");
const fmtCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

export function PointsCard({ hn, flash }: { hn: string; flash: (m: string) => void }) {
  const [d, setD] = useState<StaffPoints | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [adj, setAdj] = useState<{ pts: string; reason: string } | null>(null);
  const url = `/api/health-book/staff/${encodeURIComponent(hn)}/points`;
  const load = useCallback(async () => {
    const r = await fetch(url, { cache: "no-store" }).catch(() => null);
    setD(r?.ok ? await r.json().catch(() => null) : null);
  }, [url]);
  useEffect(() => { void load(); }, [load]);
  const post = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true); setErr(null);
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (r?.ok) { setD(j); flash(ok); return true; }
    setErr(j?.error ?? "บันทึกไม่สำเร็จ"); return false;
  };
  if (d === undefined) return <section className="card hb-card"><header><h3>แต้มสุขภาพ</h3></header><div className="muted small hb-empty">กำลังโหลด…</div></section>;
  if (!d) return null;
  const chronic = d.flags.dm || d.flags.htn;
  return (
    <section className="card hb-card">
      <header><h3>แต้มสุขภาพ · {n(d.balance)} แต้ม</h3><button type="button" className="link-btn" onClick={() => { setErr(null); setAdj({ pts: "", reason: "" }); }}>ปรับแต้ม</button></header>
      {!d.started && <div className="muted small">เริ่มเก็บแต้ม {dmy(d.startOn)}</div>}
      <div className="hb-rows">
        <div>
          <span className="grow"><b>โรคเรื้อรัง</b><div className="muted small">ได้แต้มคุมความดัน/น้ำตาลและตรวจตามรอบ{d.suggest.dm || d.suggest.htn ? ` · มียา${[d.suggest.dm && "เบาหวาน", d.suggest.htn && "ความดัน"].filter(Boolean).join(" ")}ใน 1 ปี` : ""}</div></span>
          <label className="small nowrap"><input type="checkbox" checked={d.flags.dm} disabled={busy} onChange={(e) => post({ action: "flags", dm: e.target.checked, htn: d.flags.htn }, "บันทึกแล้ว")} /> เบาหวาน</label>
          <label className="small nowrap"><input type="checkbox" checked={d.flags.htn} disabled={busy} onChange={(e) => post({ action: "flags", dm: d.flags.dm, htn: e.target.checked }, "บันทึกแล้ว")} /> ความดัน</label>
        </div>
        {chronic && <div>
          <span className="grow"><b>ตรวจปีนี้</b><div className="muted small">ติ๊กเมื่อตรวจแล้ว ได้แต้มปีละครั้ง</div></span>
          <label className="small nowrap"><input type="checkbox" checked={!!d.checks.eye} disabled={busy || !d.started} onChange={(e) => post({ action: "check", kind: "eye", on: e.target.checked }, "บันทึกแล้ว")} /> ตรวจตา{d.checks.eye ? ` ${dmy(d.checks.eye)}` : ""}</label>
          <label className="small nowrap"><input type="checkbox" checked={!!d.checks.foot} disabled={busy || !d.started} onChange={(e) => post({ action: "check", kind: "foot", on: e.target.checked }, "บันทึกแล้ว")} /> ตรวจเท้า{d.checks.foot ? ` ${dmy(d.checks.foot)}` : ""}</label>
        </div>}
        {d.codes.map((c) => (
          <div key={c.code}>
            <span className="grow"><b>{fmtCode(c.code)}</b> <span className="muted small">{c.name} · ลด {n(c.off)} บาท · ใช้ได้ถึง {dmy(c.expires)}</span></span>
            <button type="button" className="btn ghost small" disabled={busy} onClick={() => post({ action: "cancelCode", code: c.code }, "ยกเลิกรหัสแล้ว คืนแต้มแล้ว")}>ยกเลิกรหัส</button>
          </div>
        ))}
        {d.log.map((l, i) => (
          <div key={i}>
            <span className="grow">{l.what} <span className="muted small">{dmy(l.date)}{l.note ? ` · ${l.note}` : ""}</span></span>
            <b className="nowrap" style={{ color: l.pts > 0 ? "var(--success-ink)" : "var(--danger-ink)" }}>{l.pts > 0 ? "+" : "−"}{n(Math.abs(l.pts))}</b>
          </div>
        ))}
      </div>
      {!d.log.length && <div className="muted small hb-empty">ยังไม่มีแต้มปีนี้</div>}
      {err && !adj && <p className="error small" style={{ margin: 0 }}>{err}</p>}
      {adj && <>
        <div className="hb-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setAdj(null); }}>
        <form className="hb-modal" role="dialog" aria-modal="true" aria-label="ปรับแต้ม" onSubmit={async (e) => { e.preventDefault(); if (await post({ action: "adjust", pts: Number(adj.pts), reason: adj.reason }, "ปรับแต้มแล้ว")) setAdj(null); }}>
          <h2>ปรับแต้ม</h2>
          <div className="hb-two">
            <label className="hb-field">แต้ม (ใส่ลบเพื่อหัก)<input inputMode="numeric" value={adj.pts} autoFocus placeholder="เช่น 20 หรือ -20" onChange={(e) => setAdj({ ...adj, pts: e.target.value.replace(/[^\d-]/g, "").slice(0, 6) })} /></label>
            <label className="hb-field">เหตุผล<input value={adj.reason} maxLength={200} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} /></label>
          </div>
          {err && <p className="error small" style={{ margin: 0 }}>{err}</p>}
          <div className="hb-actions">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setAdj(null)}>ยกเลิก</button>
            <button type="submit" className="btn primary" disabled={busy || !Number(adj.pts) || !adj.reason.trim()}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
          </div>
        </form>
        </div>
      </>}
    </section>
  );
}
