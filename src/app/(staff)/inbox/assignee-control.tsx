"use client";

import { useState } from "react";

interface StaffOption { id: string; display_name: string; active: boolean }

/** admin เปลี่ยนได้ทุกแชท · agent รับเคสที่ไม่มีผู้ดูแล หรือส่งต่อเคสของตัวเอง */
export function AssigneeControl({ me, assignedTo, staff, onChange, showClaim = false, confirm = false }: {
  me: { id: string; role: string };
  assignedTo: string | null;
  staff: StaffOption[];
  onChange: (to: string | null) => void;
  /** มือถือ (ตามแบบ): ปุ่ม "รับเคสนี้" อยู่ที่เดิมเสมอ รับไม่ได้ = จาง */
  showClaim?: boolean;
  /** มือถือ: ถามยืนยันก่อนโอนเคสทุกครั้ง (กันแตะพลาด) */
  confirm?: boolean;
}) {
  const [pending, setPending] = useState<{ to: string | null } | null>(null);
  const isAdmin = me.role === "admin";
  const mine = assignedTo === me.id;
  const nameOf = (id: string | null) => (id ? staff.find((s) => s.id === id)?.display_name ?? "เจ้าหน้าที่" : "ไม่มี");
  const name = nameOf(assignedTo);
  const options = staff.filter((s) => s.active || s.id === assignedTo);
  const canClaim = !mine && (isAdmin || !assignedTo);
  const canChange = isAdmin || mine;
  const change = (to: string | null) => {
    if (to === assignedTo) return;
    if (confirm) setPending({ to }); else onChange(to);
  };

  return (
    <div className="assignee">
      {canChange ? (
        <label className="mode-select">
          ผู้ดูแล
          <select value={pending ? pending.to ?? "" : assignedTo ?? ""} onChange={(e) => change(e.target.value || null)}>
            {isAdmin && <option value="">ไม่มี</option>}
            {options.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
          </select>
        </label>
      ) : (
        <span className="muted small">ผู้ดูแล: {name}</span>
      )}
      {(canClaim || showClaim) && (
        <button className="btn ghost small assignee-claim" disabled={!canClaim} title={canClaim ? undefined : mine ? "คุณดูแลเคสนี้อยู่" : "เคสนี้มีผู้ดูแลแล้ว"} onClick={() => change(me.id)}>รับเคสนี้</button>
      )}
      {pending && (
        <div className="assignee-confirm" role="alertdialog" aria-label="ยืนยันเปลี่ยนผู้ดูแล">
          <div className="assignee-confirm-text">
            {pending.to === me.id ? "รับเคสนี้มาดูแลเอง" : pending.to ? <>โอนเคสให้ <b>{nameOf(pending.to)}</b></> : "เอาผู้ดูแลออก"}
            {assignedTo && pending.to !== null && <span className="muted"> (ตอนนี้: {name})</span>}
          </div>
          <div className="assignee-confirm-actions">
            <button type="button" className="btn ghost" onClick={() => setPending(null)}>ยกเลิก</button>
            <button type="button" className="btn primary" onClick={() => { const to = pending.to; setPending(null); onChange(to); }}>ยืนยัน</button>
          </div>
        </div>
      )}
    </div>
  );
}
