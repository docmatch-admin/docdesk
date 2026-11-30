"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { thaiFullDate, type Appointment } from "@/lib/appointment-rules";
import { repeatReason, type RepeatInterval } from "@/lib/appointment-repeat";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { Icon } from "./icons";
import { AppointmentForm, deliveryText, draftOf, type AppointmentDraft } from "./appointments/appointment-form";

interface Candidate { appointment: Appointment; interval: RepeatInterval; date: string }

const POLL_MS = 30_000;
const SNOOZE_KEY = "repeat-snoozed";
const readSnoozed = (): string[] => { try { return JSON.parse(sessionStorage.getItem(SNOOZE_KEY) ?? "[]"); } catch { return []; } };

/** ร่างนัดซ้ำ: ข้อมูลเดิมทั้งหมด เปลี่ยนแค่วัน · ไม่เอาหมายเหตุเก่าติดมา */
export const repeatDraft = (a: Appointment, date: string): AppointmentDraft => ({ ...draftOf(a), appoint_date: date, note: "" });

/**
 * คนไข้มาตามนัดแล้ว (ระบบขีดว่ามาแล้ว) → ถามเจ้าหน้าที่ว่าจะนัดครั้งต่อไปไหม
 * กด "ตรวจและยืนยันนัด" แล้วเปิดฟอร์มเป็นแผงขวาทับหน้าเดิม ไม่เปลี่ยนหน้า งานที่พิมพ์ค้างในแชท/ฟอร์มจึงไม่หาย
 * ใครจัดการแล้ว (ลงนัด/ไม่ต้องนัด) popup หายทุกเครื่องภายใน 30 วินาที หรือทันทีที่ realtime แจ้ง
 */
export function RepeatPrompt() {
  const pathname = usePathname();
  const sb = useMemo(() => supabaseBrowser(), []);
  const [list, setList] = useState<Candidate[]>([]);
  const [snoozed, setSnoozed] = useState<string[]>([]);
  const [editing, setEditing] = useState<Candidate | null>(null);
  const [done, setDone] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    const r = await fetch("/api/appointments/repeat", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const j = (await r.json().catch(() => ({}))) as { candidates?: Candidate[] };
    setList(j.candidates ?? []);
  }, []);

  useEffect(() => {
    setSnoozed(readSnoozed());
    load();
    const t = setInterval(load, POLL_MS);
    const onVisible = () => load();
    document.addEventListener("visibilitychange", onVisible);
    // นัดเปลี่ยนสถานะเป็น "มาแล้ว" หรือมีคนจัดการแล้ว: โหลดใหม่ทันที (หน่วงเล็กน้อยรวมหลายการเปลี่ยนแปลง)
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ch = sb.channel("repeat-prompt").on("postgres_changes", { event: "UPDATE", schema: "public", table: "appointments" }, () => {
      clearTimeout(timer); timer = setTimeout(load, 1500);
    }).subscribe();
    return () => { clearInterval(t); clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); sb.removeChannel(ch); };
  }, [load, sb]);

  const current = list.find((c) => !snoozed.includes(c.appointment.id)) ?? null;
  const later = (id: string) => {
    const next = [...snoozed, id];
    setSnoozed(next);
    try { sessionStorage.setItem(SNOOZE_KEY, JSON.stringify(next)); } catch { /* ไม่เป็นไร */ }
  };
  async function handled(id: string, outcome: "booked" | "none") {
    setBusy(true);
    await fetch("/api/appointments/repeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, outcome }) }).catch(() => null);
    setBusy(false);
    setList((l) => l.filter((c) => c.appointment.id !== id));
  }

  useEffect(() => {
    if (!current || editing) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") later(current.appointment.id); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // หน้าพิมพ์ใบนัดไม่ต้องมี popup ทับ
  if (/\/print(\/|$)/.test(pathname ?? "")) return null;

  if (editing) {
    const a = editing.appointment;
    return (
      <div className="drawer-overlay repeat-overlay" onClick={() => setEditing(null)}>
        <aside className="drawer" role="dialog" aria-modal="true" aria-label="ตรวจและยืนยันนัดครั้งต่อไป" onClick={(e) => e.stopPropagation()}>
          <header className="drawer-head">
            <h2>นัดครั้งต่อไป</h2>
            <button type="button" className="icon-btn" aria-label="ปิด" onClick={() => setEditing(null)}><Icon name="x" /></button>
          </header>
          <div className="drawer-body">
            <div className="drawer-summary">
              <div className="drawer-name">{a.patient_name}{a.hn && <span className="muted small"> · HN {a.hn.replace(/^0+(?=\d)/, "")}</span>}</div>
              <div className="muted small">{repeatReason(editing.interval, a.purpose_text ?? "")} · ตรวจวัน เวลา และรายละเอียด แล้วกดยืนยัน</div>
            </div>
            <AppointmentForm compact lockHn initial={repeatDraft(a, editing.date)} conversationId={a.conversation_id ?? undefined}
              saveLabel="ยืนยันนัด" onCancel={() => setEditing(null)}
              onSaved={async (r) => {
                await handled(a.id, "booked");
                setDone({ id: r.appointment.id, text: `ยืนยันนัดแล้ว · ${deliveryText(r.delivery)}` });
                setEditing(null);
              }} />
          </div>
        </aside>
      </div>
    );
  }

  if (done) {
    return (
      <div className="repeat-pop-wrap" role="status">
        <div className="repeat-pop card">
          <b>{done.text}</b>
          <div className="row">
            <Link className="btn primary" href={`/appointments/${done.id}/print`} onClick={() => setDone(null)}>พิมพ์ใบนัด</Link>
            <button type="button" className="btn ghost" onClick={() => setDone(null)}>ปิด</button>
          </div>
        </div>
      </div>
    );
  }

  if (!current) return null;
  const a = current.appointment;
  const more = list.filter((c) => !snoozed.includes(c.appointment.id)).length - 1;
  return (
    <div className="repeat-pop-wrap">
      <div className="repeat-pop card" role="alertdialog" aria-label="นัดครั้งต่อไป">
        <div className="repeat-pop-title">มาตามนัดแล้ว · นัดครั้งต่อไปไหม?</div>
        <div className="repeat-pop-name">{a.patient_name}{a.hn && <span className="muted small"> · HN {a.hn.replace(/^0+(?=\d)/, "")}</span>}</div>
        {a.purpose_text && <div className="muted">{a.purpose_text}</div>}
        <div className="repeat-pop-date">{thaiFullDate(current.date)}</div>
        <div className="muted small">อีก {current.interval.days} วัน · {repeatReason(current.interval, a.purpose_text ?? "")}</div>
        <div className="row repeat-pop-actions">
          <button type="button" className="btn primary" disabled={busy} onClick={() => setEditing(current)}>ตรวจและยืนยันนัด</button>
          <button type="button" className="btn outline" disabled={busy} onClick={() => handled(a.id, "none")}>ไม่ต้องนัด</button>
          <button type="button" className="btn ghost" onClick={() => later(a.id)}>ไว้ก่อน</button>
        </div>
        {more > 0 && <div className="muted small">ยังมีอีก {more} ราย</div>}
      </div>
    </div>
  );
}
