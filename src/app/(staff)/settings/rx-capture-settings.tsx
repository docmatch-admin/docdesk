"use client";

import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { SetGroup, useAreaAccess } from "./settings-save";
import { dmyTimeAt } from "@/lib/date-format";

/**
 * เครื่องที่ส่งวิธีใช้ยาจาก EHP CiS (ส่วนขยาย DocDesk บนเครื่องหมอ)
 * เพิ่มเครื่อง = ได้รหัสเครื่องครั้งเดียว ไปวางในส่วนขยาย · ยกเลิกได้ · ทำทันที ไม่ต้องกดบันทึกรวม
 */
interface Device { id: string; name: string; createdAt: string; lastSeenAt: string | null; lastCount: number | null }

export function RxCaptureSettings() {
  const [list, setList] = useState<Device[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  // กดยกเลิกครั้งแรก = ถามยืนยันในแถว (ไม่ใช้ window.confirm)
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const canEdit = useAreaAccess("hbVaccines") === "edit";

  const load = () => fetch("/api/health-book/rx-devices").then((r) => (r.ok ? r.json() : null)).then((j) => setList((j?.devices ?? []) as Device[])).catch(() => setList([]));
  useEffect(() => { void load(); }, []);

  const add = async () => {
    setBusy(true); setErr(null); setCopied(false);
    const r = await fetch("/api/health-book/rx-devices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (!r?.ok) { setErr(j?.error ?? "เพิ่มเครื่องไม่สำเร็จ"); return; }
    setMade({ name: j.device.name, token: j.token }); setName(""); void load();
  };
  const revoke = async (d: Device) => {
    setConfirmId(null);
    await fetch(`/api/health-book/rx-devices?id=${encodeURIComponent(d.id)}`, { method: "DELETE" }).catch(() => null);
    if (made && list?.find((x) => x.id === d.id)?.name === made.name) setMade(null);
    void load();
  };
  const copy = async () => {
    if (!made) return;
    try { await navigator.clipboard.writeText(made.token); setCopied(true); } catch { setCopied(false); }
  };

  return (
    <div className="hb-settings">
      <SetGroup title="วิธีใช้ยาจาก EHP" area="hbVaccines" info="ส่วนขยาย DocDesk บนเครื่องที่หมอสั่งยา อ่านวิธีใช้จากหน้าสั่งยาของ EHP แล้วส่งมาเติมให้ตอนบันทึกยา · 1 เครื่อง 1 รหัส">
        {list === null ? <p className="muted small">กำลังโหลด…</p> : list.length > 0 ? (
          <div className="hb-rows">
            {list.map((d) => (
              <div key={d.id}>
                <span className="grow"><b>{d.name}</b> <span className="muted small">{d.lastSeenAt ? `ส่งล่าสุด ${dmyTimeAt(d.lastSeenAt)}` : "ยังไม่เคยส่ง"}</span></span>
                {canEdit && (confirmId === d.id
                  ? <><button type="button" className="btn small danger" onClick={() => void revoke(d)}>ยกเลิกรหัสเครื่องนี้</button><button type="button" className="btn small ghost" onClick={() => setConfirmId(null)}>ไม่ใช่</button></>
                  : <button type="button" className="icon-btn" aria-label={`ยกเลิกรหัส ${d.name}`} onClick={() => setConfirmId(d.id)}><Icon name="x" size={16} /></button>)}
              </div>
            ))}
          </div>
        ) : <p className="muted small">ยังไม่มีเครื่อง</p>}
        {made && (
          <div className="hb-rows">
            <div>
              <span className="grow">รหัสของ <b>{made.name}</b> (แสดงครั้งเดียว): <code>{made.token}</code></span>
              <button type="button" className="btn ghost small" onClick={() => void copy()}>{copied ? "คัดลอกแล้ว" : "คัดลอก"}</button>
            </div>
          </div>
        )}
        {canEdit && (
          <form className="hb-actions" style={{ justifyContent: "flex-start", alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <label className="hb-field" style={{ flex: 1 }}>ชื่อเครื่อง<input value={name} placeholder="ห้องตรวจ 1" maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
            <button type="submit" className="btn ghost" disabled={busy || !name.trim()}>เพิ่มเครื่อง</button>
          </form>
        )}
        {err && <p className="small status-hint">{err}</p>}
      </SetGroup>
    </div>
  );
}
