"use client";

import { thaiDateTime } from "@/lib/time-format";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  bangkokToday, canRestore, CANCEL_REASON_LABEL, doseGiven, DELIVERY_LABEL, deliveryState, isEditable, STATUS_LABEL, statusText, thaiFullDate, thaiMediumDate as thaiShortDateFull, timePhrase, timeShort,
  type Appointment, type CancelReason,
} from "@/lib/appointment-rules";
import { repeatReason } from "@/lib/appointment-repeat";
import { MissedReschedule } from "./missed-reschedule";
import { Icon } from "../icons";
import { AppointmentForm, deliveryText, draftOf, type AppointmentDraft } from "./appointment-form";
import { LinkedAccounts, type LinkedAccountRow } from "./linked-accounts";

interface EventRow { id: string; kind: string; actor: "staff" | "customer" | "system"; staff_name: string | null; channel: string | null; detail: Record<string, unknown>; created_at: string }
interface RescheduleRequest { date: string; slot_id: string; time_start: string; time_end: string; requested_at: string }
interface Detail { appointment: Appointment; events: EventRow[]; series: Appointment[]; accounts: LinkedAccountRow[]; request: RescheduleRequest | null }

const EVENT_LABEL: Record<string, string> = {
  created: "ลงนัด", edited: "แก้ไขรายละเอียด", rescheduled: "เปลี่ยนวัน/เวลา", cancelled: "ยกเลิกนัด", restored: "กู้คืนนัด",
  sent: "ส่งข้อความ", send_failed: "ส่งไม่ได้", send_skipped: "ไม่ได้ส่งข้อความ", confirmed: "คนไข้กดยืนยัน",
  reschedule_requested: "คนไข้ขอเลื่อน", reschedule_approved: "อนุมัติวันที่คนไข้เลือก", reschedule_dismissed: "ไม่ใช้วันที่คนไข้เลือก (โทรคุย)", linked: "คนไข้สแกน QR ผูกแชท", called: "ติ๊กโทรแล้ว", call_unmarked: "เอาติ๊กโทรออก",
  attended: "มาตามนัด", wrong_date: "มาผิดนัด (สถานะเดิม เลิกใช้แล้ว)", wrong_date_reverted: "เอาสถานะมาผิดนัดออก", repeat_handled: "จัดการนัดครั้งต่อไปแล้ว", no_show: "ไม่มาตามนัด", reminder_skipped: "ข้ามการเตือน", hn_match_suggested: "เสนอจับคู่ HN",
  hn_match_accepted: "ยืนยันจับคู่ HN", unlinked: "ยกเลิกการผูกแชท",
};
const KIND_LABEL: Record<string, string> = { new: "นัดใหม่", changed: "เปลี่ยนนัด", reminder: "เตือนก่อนวันนัด", cancelled: "แจ้งยกเลิก", linked: "ผูกแชท", join: "ลิงก์เข้าห้องก่อนถึงเวลา", ready: "แพทย์เปิดห้องแล้ว" };
/** รหัสเหตุผลการส่งไม่ได้ในประวัติ */
const REASON_LABEL: Record<string, string> = {
  no_chat: "ยังไม่มีแชท", outside_24h: "เกิน 24 ชม. (Facebook/Instagram)", web: "แชทหน้าเว็บ", archived: "แชทนำเข้า", unsupported: "ช่องทางไม่รองรับ",
  unfollowed: "เลิกติดตาม LINE", quota: "โควตา LINE หมด", quota_low: "โควตา LINE เหลือน้อย งดส่งทันที", send_on_create_off: "ปิดส่งทันทีเมื่อลงนัด",
};
const ACTOR_LABEL ={ staff: "เจ้าหน้าที่", customer: "คนไข้", system: "ระบบ" };
const timeTh = (iso: string) => thaiDateTime(iso);

function eventText(e: EventRow): string {
  const d = e.detail ?? {};
  const base = EVENT_LABEL[e.kind] ?? e.kind;
  const extra = [
    typeof d.kind === "string" ? KIND_LABEL[d.kind] ?? d.kind : null,
    typeof d.from === "string" && typeof d.to === "string" ? `${d.from} → ${d.to}` : null,
    typeof d.reason === "string" ? REASON_LABEL[d.reason] ?? d.reason : null,
    e.channel ? e.channel.toUpperCase() : null,
    // HN เดียวหลายบัญชี: บอกว่าบัญชีไหนกด/สแกน
    typeof d.account === "string" && d.account ? `บัญชี ${d.account}${d.relation === "relative" ? " (ญาติ)" : ""}` : null,
    d.added === true ? "เพิ่มบัญชีรับแจ้งเตือน" : null,
  ].filter(Boolean);
  return extra.length ? `${base} · ${extra.join(" · ")}` : base;
}

/**
 * รายละเอียดนัดแบบ drawer ใช้ทั้งหน้านัดหมายและกล่องขวาของแชท
 * แก้ไข/ยกเลิกได้เฉพาะนัดที่ยังเปิดอยู่ มาแล้ว/ไม่มา/ยกเลิก ดูอย่างเดียว (ยกเลิกวันนี้กู้คืนได้)
 */
export function AppointmentDrawer({ id, canOpenChat, isAdmin = false, initialMode = "view", onClose, onChanged }: {
  id: string;
  canOpenChat: boolean;
  isAdmin?: boolean;
  /** เปิดมาที่โหมดแก้ไขเลย (ปุ่มดินสอบนการ์ดนัด) */
  initialMode?: "view" | "edit" | "cancel";
  onClose: () => void;
  onChanged: (message?: string) => void;
}) {
  const [data, setData] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"view" | "edit" | "cancel" | "repeat">("view");
  const [repeatDraftValue, setRepeatDraftValue] = useState<{ draft: AppointmentDraft; hint: string } | null>(null);
  const [reason, setReason] = useState<CancelReason | "">("");
  const [reasonText, setReasonText] = useState("");
  const [busy, setBusy] = useState(false);
  const [askPrint, setAskPrint] = useState("");
  const [scope, setScope] = useState<"one" | "series">("one");

  const load = useCallback(async () => {
    const r = await fetch(`/api/appointments/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setErr(j.error ?? "โหลดนัดไม่สำเร็จ");
    setData({ appointment: j.appointment, events: j.events, series: j.series ?? [], accounts: j.accounts ?? [], request: j.reschedule_request ?? null });
  }, [id]);

  useEffect(() => { setMode("view"); setAskPrint(""); setData(null); load(); }, [load]);
  // เปิดแก้ไขครั้งเดียวเมื่อโหลดแล้วและนัดยังแก้ได้ (บันทึกแล้วโหลดใหม่ไม่เด้งกลับเข้าแก้ไข)
  const editOpened = useRef(false);
  useEffect(() => {
    if (initialMode === "view" || editOpened.current || !data) return;
    editOpened.current = true;
    if (isEditable(data.appointment)) setMode(initialMode);
  }, [initialMode, data]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function decideReschedule(action: "approve" | "dismiss") {
    setBusy(true);
    setErr("");
    const r = await fetch(`/api/appointments/${id}/reschedule`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "บันทึกไม่สำเร็จ");
    await load();
    onChanged(action === "approve" ? `เลื่อนนัดแล้ว${j.delivery ? ` · ${deliveryText(j.delivery)}` : ""}` : "ล้างคำขอแล้ว โทรนัดวันใหม่กับคนไข้");
  }

  async function cancel(e: React.FormEvent) {
    e.preventDefault();
    if (!reason) return setErr("เลือกเหตุผลการยกเลิก");
    if (reason === "other" && !reasonText.trim()) return setErr("พิมพ์เหตุผลการยกเลิก");
    setBusy(true);
    setErr("");
    const r = await fetch(`/api/appointments/${id}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason, reason_text: reasonText, scope }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "ยกเลิกไม่สำเร็จ");
    setMode("view");
    setReason(""); setReasonText("");
    await load();
    onChanged(`ยกเลิกนัดแล้ว${j.cancelled > 1 ? ` ${j.cancelled} นัด` : ""}${j.delivery ? ` · ${deliveryText(j.delivery)}` : " · ไม่ได้ส่งข้อความ (ลงนัดผิด)"}`);
  }

  /** นัดซ้ำ (เฉพาะนัดที่มาแล้ว): ฟอร์มนัดใหม่ข้อมูลเดิม วัน = วันที่มา + ระยะนัดเดิม */
  async function startRepeat() {
    if (!data) return;
    setErr("");
    const r = await fetch(`/api/appointments/repeat?for=${id}`, { cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as { suggestion?: { date: string; days: number } | null };
    const s = j.suggestion;
    const draft = { ...draftOf(data.appointment), appoint_date: s?.date ?? "", note: "" };
    setRepeatDraftValue({ draft, hint: s ? repeatReason(s.days) : "ไม่รู้ระยะนัดเดิม เลือกวันนัดเอง" });
    setMode("repeat");
  }

  async function restore() {
    setBusy(true);
    const r = await fetch(`/api/appointments/${id}/restore`, { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "กู้คืนไม่สำเร็จ");
    await load();
    onChanged("กู้คืนนัดแล้ว");
  }

  const a = data?.appointment;
  const editable = a ? isEditable(a) : false;
  const state = a ? deliveryState(a) : "closed";
  const series = data?.series ?? [];
  const following = a?.series_seq ? series.filter((x) => (x.series_seq ?? 0) > (a.series_seq ?? 0) && isEditable(x)).length : 0;

  return (
    <div className="drawer-overlay" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="รายละเอียดนัด" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>รายละเอียดนัด</h2>
          <button type="button" className="icon-btn" aria-label="ปิด" onClick={onClose}><Icon name="x" /></button>
        </header>
        {!a && !err && <div className="muted small drawer-body">กำลังโหลด…</div>}
        {err && <div className="error small drawer-err" role="alert">{err}</div>}
        {a && (
          <div className="drawer-body">
            <div className="drawer-summary">
              {a.series_id && <span className="chip tiny appt-series-chip">{a.series_label ?? "นัดในชุด"} · {a.series_seq}/{Math.max(...series.map((x) => x.series_seq ?? 0))}</span>}
              <div className={`drawer-name ${a.status === "cancelled" ? "struck" : ""}`}>{a.patient_name}{a.hn && <span className="muted small"> · HN {a.hn.replace(/^0+(?=\d)/, "")}</span>}</div>
              <div className={`drawer-when ${a.status === "cancelled" ? "struck" : ""}`}>{thaiFullDate(a.appoint_date)}</div>
              <div className="muted">{timePhrase(a)}</div>
              <div className="drawer-chips">
                {a.telemed_id && <span className="chip tele">ออนไลน์</span>}
                <span className={`chip appt-status-${a.status}`}>{statusText(a)}</span>
                {state !== "closed" && <span className="chip">{DELIVERY_LABEL[state]}</span>}
                {a.called_at && <span className="chip">โทรแล้ว</span>}
              </div>
            </div>

            {askPrint && (
              <div className="drawer-ask" role="status">
                <span>{askPrint} · พิมพ์ใบนัดใหม่ไหม?</span>
                <Link className="btn primary small" href={`/appointments/${a.id}/print?reprint=1`}>พิมพ์ใบนัดใหม่</Link>
                <button type="button" className="btn ghost small" onClick={() => setAskPrint("")}>ไม่ต้อง</button>
              </div>
            )}

            {mode === "repeat" && repeatDraftValue ? (
              <>
                <div className="muted small">นัดซ้ำ · {repeatDraftValue.hint}</div>
                <AppointmentForm compact lockHn showPatient={false} initial={repeatDraftValue.draft} conversationId={a.conversation_id ?? undefined}
                  saveLabel="ยืนยันนัด" onCancel={() => setMode("view")}
                  onSaved={async (r) => {
                    setMode("view");
                    await fetch("/api/appointments/repeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: a.id, outcome: "booked" }) }).catch(() => null);
                    onChanged(`ยืนยันนัดซ้ำแล้ว · ${deliveryText(r.delivery)}`);
                  }} />
              </>
            ) : mode === "edit" ? (
              <AppointmentForm compact showPatient={false} initial={draftOf(a)} appointmentId={a.id} onlineBooked={!!a.telemed_id} seriesFollowing={following}
                onCancel={() => setMode("view")}
                onSaved={async (r) => {
                  setMode("view");
                  await load();
                  const msg = `${r.delivery ? `บันทึกแล้ว · ${deliveryText(r.delivery)}` : "บันทึกแล้ว"}${r.shifted ? ` · เลื่อนนัดถัดไปตาม ${r.shifted} นัด` : ""}`;
                  // เปลี่ยนวันหรือเวลา: ใบนัดเดิมใช้ไม่ได้แล้ว
                  if (r.moved) setAskPrint(msg);
                  onChanged(msg);
                }} />
            ) : mode === "cancel" ? (
              <form className="drawer-cancel" onSubmit={cancel}>
                <b>เหตุผลการยกเลิก</b>
                {(Object.keys(CANCEL_REASON_LABEL) as CancelReason[]).map((k) => (
                  <label key={k} className="raw">
                    <input type="radio" name="cancel-reason" checked={reason === k} onChange={() => setReason(k)} />
                    {CANCEL_REASON_LABEL[k]}{k === "mistake" && <span className="muted small"> (ไม่ส่งข้อความแจ้งคนไข้)</span>}
                  </label>
                ))}
                {reason === "other" && <input autoFocus aria-label="เหตุผลอื่น" placeholder="พิมพ์เหตุผล" value={reasonText} onChange={(e) => setReasonText(e.target.value)} />}
                {a.series_id && (
                  <>
                    <b>ยกเลิกแค่ไหน</b>
                    <label className="raw"><input type="radio" name="cancel-scope" checked={scope === "one"} onChange={() => setScope("one")} /> เฉพาะนัดนี้ ({a.series_label})</label>
                    <label className="raw"><input type="radio" name="cancel-scope" checked={scope === "series"} onChange={() => setScope("series")} /> ทั้งชุด (นัดที่ยังไม่ถึงทั้งหมด)</label>
                  </>
                )}
                <div className="row">
                  <button className="btn danger-solid" disabled={busy || !reason}>{busy ? "กำลังยกเลิก…" : "ยืนยันยกเลิกนัด"}</button>
                  <button type="button" className="btn ghost" onClick={() => { setMode("view"); setErr(""); }}>กลับ</button>
                </div>
              </form>
            ) : (
              <>
                <dl className="drawer-dl">
                  <dt>เหตุผลนัด</dt><dd>{a.purpose_text || "–"}</dd>
                  <dt>การปฏิบัติตัว</dt><dd>{a.instructions || "–"}</dd>
                  {/* ไม่ระบุผู้นัด: ตัดทั้งบรรทัด */}
                  {a.provider && <><dt>ผู้นัด</dt><dd>{a.provider}</dd></>}
                  <dt>หมายเหตุ</dt><dd>{a.note || "–"}</dd>
                  <dt>เบอร์</dt><dd>{a.phone ? <a href={`tel:${a.phone.replace(/[^\d+]/g, "")}`}>{a.phone}</a> : "–"}</dd>
                  {editable && a.join_url && <><dt>ห้องปรึกษา</dt><dd><button type="button" className="link-btn" onClick={() => navigator.clipboard.writeText(a.join_url!).then(() => onChanged("คัดลอกลิงก์แล้ว ส่งให้คนไข้เท่านั้น"), () => setErr("คัดลอกไม่สำเร็จ"))}>คัดลอกลิงก์ของคนไข้</button></dd></>}
                  <dt>รหัสใบนัด</dt><dd><code>#{a.link_code}</code></dd>
                  {a.status === "cancelled" && <><dt>เหตุผลยกเลิก</dt><dd>{a.cancel_reason || "–"}{a.cancelled_at ? ` · ${timeTh(a.cancelled_at)}` : ""}</dd></>}
                  {a.last_send_error && <><dt>ส่งไม่ได้</dt><dd className="error">{a.last_send_error}</dd></>}
                </dl>
                <div className="drawer-actions">
                  {editable && <button type="button" className="btn primary" onClick={() => { setErr(""); setMode("edit"); }}>แก้ไข</button>}
                  {a.status === "attended" && a.hn && !a.series_id && <button type="button" className="btn outline" onClick={startRepeat}>นัดซ้ำ</button>}
                  {editable && <button type="button" className="btn outline danger" onClick={() => { setErr(""); setMode("cancel"); }}>ยกเลิกนัด</button>}
                  {a.status === "no_show" && !a.telemed_id && <MissedReschedule id={a.id} name={a.patient_name} today={bangkokToday()} className="btn outline" onDone={(_id, m) => onChanged(m)} />}
                  {canRestore(a) && <button type="button" className="btn outline" disabled={busy} onClick={restore}>กู้คืนนัด</button>}
                  {a.status !== "cancelled" && !a.telemed_id && <Link className="btn ghost" href={`/appointments/${a.id}/print?reprint=1`}>พิมพ์ใบนัดซ้ำ</Link>}
                  {canOpenChat && a.conversation_id && <Link className="btn ghost" href={`/inbox?c=${a.conversation_id}`}>ไปที่แชท</Link>}
                </div>
                {!editable && a.status !== "cancelled" && <p className="muted small">นัดนี้{STATUS_LABEL[a.status]}แล้ว{a.status === "no_show" ? " เลื่อนวันได้ นอกนั้นดูได้อย่างเดียว" : " ดูได้อย่างเดียว"}</p>}
              </>
            )}

            {mode === "view" && data?.request && data.appointment.status === "reschedule_requested" && (
              <section className="drawer-reschedule" aria-label="คำขอเลื่อนนัดจากคนไข้">
                <div><b>คนไข้ขอเลื่อนเป็น</b> {thaiFullDate(data.request.date)} เวลา {data.request.time_start}–{data.request.time_end} น.</div>
                <div className="muted small">เดิม {thaiFullDate(data.appointment.appoint_date)} {timeShort(data.appointment)} น. · อนุมัติแล้วระบบส่งข้อความวันนัดใหม่ให้คนไข้</div>
                <div className="row">
                  <button type="button" className="btn primary" disabled={busy} onClick={() => decideReschedule("approve")}>อนุมัติเลื่อน</button>
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => decideReschedule("dismiss")}>จะโทรคุยเอง</button>
                </div>
              </section>
            )}
            {mode === "view" && (data?.accounts.length ?? 0) > 0 && (
              <section className="drawer-accounts">
                <LinkedAccounts accounts={data!.accounts} isAdmin={isAdmin}
                  setRelation={async (acc, relation) => {
                    const r = await fetch(`/api/appointments/${id}/accounts`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversation_id: acc.conversation_id, relation }) });
                    if (!r.ok) setErr((await r.json().catch(() => ({}))).error ?? "แก้ป้ายไม่สำเร็จ");
                    await load(); onChanged();
                  }}
                  detach={async (acc) => {
                    const r = await fetch(`/api/appointments/${id}/accounts?conversation_id=${acc.conversation_id}`, { method: "DELETE" });
                    if (!r.ok) setErr((await r.json().catch(() => ({}))).error ?? "ยกเลิกการผูกไม่สำเร็จ");
                    await load(); onChanged("ยกเลิกการผูกบัญชีแล้ว");
                  }} />
              </section>
            )}

            {series.length > 1 && (
              <section className="drawer-series">
                <h3>นัดในชุดนี้</h3>
                <ol>
                  {series.map((x) => (
                    <li key={x.id} className={x.id === a.id ? "current" : ""}>
                      {doseGiven(x)
                        ? <>✓ <b>{x.series_label}</b> · {thaiShortDateFull(x.appoint_date)}<span className="muted small"> · ฉีดแล้ว</span></>
                        : <><b>{x.series_label}</b> · {thaiShortDateFull(x.appoint_date)} · {timeShort(x)} น.<span className="muted small"> · {STATUS_LABEL[x.status]}</span></>}
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <section className="drawer-history">
              <h3>ประวัติ</h3>
              <ol>
                {[...(data?.events ?? [])].reverse().map((e) => (
                  <li key={e.id}>
                    <span className="drawer-history-text">{eventText(e)}</span>
                    <span className="muted small">{timeTh(e.created_at)} · {e.staff_name ?? ACTOR_LABEL[e.actor]}</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
