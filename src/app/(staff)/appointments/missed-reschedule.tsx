"use client";

import { DateInput } from "@/components/date-input";
import { useEffect, useRef, useState } from "react";

/**
 * ปุ่ม "เลื่อนนัด" ของนัดที่ขาด: เลือกวันใหม่ในป๊อปอัปเล็ก ไม่ต้องเปลี่ยนหน้า
 * บันทึกแล้วนัดกลับเป็นนัดปกติ (ออกจากรายการขาดนัด) และส่งข้อความเปลี่ยนนัดให้คนไข้ตามปกติ
 */
export function MissedReschedule({ id, name, today, onDone, className = "btn ghost small" }: {
  id: string; name: string; today: string; onDone: (id: string, message: string) => void; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  async function save() {
    if (!date) return setErr("เลือกวันใหม่ก่อน");
    setBusy(true); setErr("");
    const res = await fetch(`/api/appointments/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reschedule_missed: date }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setErr((await res?.json().catch(() => ({})))?.error ?? "เลื่อนนัดไม่สำเร็จ"); return; }
    setOpen(false);
    onDone(id, `เลื่อนนัดของ ${name} แล้ว`);
  }

  return (
    <span className="missed-rs" ref={box} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={className} aria-expanded={open} onClick={() => { setOpen((v) => !v); setErr(""); }}>เลื่อนนัด</button>
      {open && (
        <div className="missed-rs-pop" role="dialog" aria-label={`เลื่อนนัด ${name}`}>
          <label className="raw small">วันนัดใหม่
            <DateInput value={date} min={today} onChange={setDate} />
          </label>
          {err && <p className="err small">{err}</p>}
          <div className="missed-rs-actions">
            <button type="button" className="btn ghost small" onClick={() => setOpen(false)}>ยกเลิก</button>
            <button type="button" className="btn primary small" disabled={busy || !date} onClick={save}>{busy ? "กำลังบันทึก…" : "ยืนยันเลื่อน"}</button>
          </div>
        </div>
      )}
    </span>
  );
}
