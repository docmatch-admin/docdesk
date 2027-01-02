"use client";

import { DateInput } from "@/components/date-input";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { everyVisible } from "@/lib/visible-poll";
import { Icon } from "../../icons";
import { levelArrow, levelTone, shortHn, splitLevelLabel, type Thresholds } from "@/lib/health-book-rules";
import {
  addDays, autoDays, guessPlan, nextDoseNo, rxPlan, vaccineGroupOf, type VaxDose, reviewClass, reviewLabel, skipLabel, vaxReviewClass, vaxReviewLabel,
  thDateFull, thDateShort, whenShort, type Plan as RxPlan,
} from "@/lib/health-book-staff-rules";
import { LabValuesModal } from "./lab-values-modal";
import { PointsCard } from "./points-card";
import { LabelDrawer, type LabelSource } from "./label-drawer";
import { MedEditDrawer } from "./med-edit-drawer";
import { planBody, PlanFields, type Plan } from "./plan-fields";
import { changeLabel, changeText } from "@/lib/visit-med-edit-rules";
import { ekgReadingClass, ekgReadingLabel, ekgSendState, type EkgRow } from "@/lib/ekg-rules";
import { EkgDrawer } from "../../ekg-drawer";
import { VisitHistoryBlock } from "../../inbox/visit-history";
import type { BookMed, BookVaccine, BookVisit, BookVisitVax, BookVital, PatientBook, VisitDrugLine } from "@/lib/health-book-staff";

type Modal =
  | { kind: "visit"; visit: BookVisit; queue: VisitDrugLine[]; i: number; plan: Plan }
  | { kind: "med"; med: BookMed | null; name: string; start: string; plan: Plan }
  | { kind: "vaccine"; v: BookVaccine | null; from?: { vn: string; icode: string; drugName: string }; name: string; doseNo: string; doseAuto?: boolean; doseTotal: string; givenOn: string; nextDue: string };

const RIGHTS_SHORT = (r: string | null) => (r ? r.replace(/\s*\(.*\)$/, "") : null);

export function BookClient({ hn, focusVn, canChat }: { hn: string; focusVn: string | null; canChat: boolean }) {
  const [book, setBook] = useState<PatientBook | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, Set<string>>>({});
  const [modal, setModal] = useState<Modal | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [labId, setLabId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [labels, setLabels] = useState<LabelSource | null>(null);
  const [editVn, setEditVn] = useState<string | null>(null);
  const [ekg, setEkg] = useState<EkgRow | "new" | null>(null);
  const [oldLab, setOldLab] = useState<string | null>(null);
  const [oldLabNote, setOldLabNote] = useState<{ tone: "ok" | "wait" | "bad"; text: string } | null>(null);

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 3000); };
  const load = useCallback(async () => {
    const r = await fetch(`/api/health-book/staff/${encodeURIComponent(hn)}`).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (r?.ok && j) { setBook(j); setFailed(null); } else setFailed(j?.error ?? "โหลดไม่สำเร็จ");
  }, [hn]);
  useEffect(() => { load(); }, [load]);
  // ยาเพิ่งสั่ง: ดึงยาวันนี้จาก iService ทันทีที่เปิดหน้า (ไม่ต้องรอรอบ) แล้วโหลดใหม่ถ้าได้ข้อมูลใหม่
  useEffect(() => {
    let off = false;
    fetch("/api/health-book/staff/refresh", { method: "POST" }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off && j && !j.skipped) load(); }).catch(() => {});
    return () => { off = true; };
  }, [load]);
  // หมอเพิ่งสั่ง/แก้ยา: หน้าอัปเดตเองทุก 15 วินาที · กำลังแก้หรือพิมพ์อยู่ = ไม่โหลดทับ
  const editing = !!(modal || labels || editVn || labId || ekg || busy);
  const editingRef = useRef(editing);
  useEffect(() => { editingRef.current = editing; }, [editing]);
  useEffect(() => {
    let off = false;
    const typing = () => !!document.activeElement?.closest("input, textarea, select");
    const stop = everyVisible(async () => {
      if (editingRef.current || typing()) return;
      const res = await fetch(`/api/health-book/staff/${encodeURIComponent(hn)}`).catch(() => null);
      const j = res?.ok ? await res.json().catch(() => null) : null;
      if (j && !off && !editingRef.current && !typing()) setBook(j);
    }, 15_000);
    return () => { off = true; stop(); };
  }, [hn]);
  // เลื่อนไปที่ visit ที่กดมาครั้งเดียว (อัปเดตเองแล้วไม่ดึงจอกลับ)
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!book || !focusVn || scrolledTo.current === focusVn) return;
    scrolledTo.current = focusVn;
    document.getElementById(`visit-${focusVn}`)?.scrollIntoView({ block: "center" });
  }, [book, focusVn]);

  const post = async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true); setErr(null);
    const r = await fetch(`/api/health-book/staff/${encodeURIComponent(hn)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (!r?.ok || !j) { setErr(j?.error ?? "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง"); return false; }
    setBook(j);
    window.dispatchEvent(new CustomEvent("docdesk:hb-changed"));
    return true;
  };

  // ผลก่อนเริ่มระบบ: ไล่หาในระบบแล็บเฉพาะคนนี้ → เก็บไฟล์ → อ่านค่า → ขึ้นสมุด (ไม่ส่ง LINE)
  const pullOldLabs = async () => {
    const call = async (body: Record<string, unknown>) => {
      const r = await fetch("/api/lab-results/old", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hn, ...body }) }).catch(() => null);
      const j = r ? await r.json().catch(() => null) : null;
      if (!r?.ok || !j) throw new Error(j?.error ?? "ดึงผลไม่สำเร็จ ลองใหม่อีกครั้ง");
      return j;
    };
    setOldLabNote(null); setOldLab("กำลังค้นหา…");
    const ids = new Set<string>(), diff = new Set<string>();
    let already = 0, hold = 0, check = 0, added = 0, from = "";
    try {
      let cursor: unknown = null;
      for (let i = 0; i < 40; i++) {
        const j = await call({ action: "scan", cursor });
        (j.ids as string[]).forEach((x) => ids.add(x)); (j.nameDiff as string[]).forEach((x) => diff.add(x));
        already += j.already; from = j.from; cursor = j.next;
        if (!cursor) break;
        if (j.reached) setOldLab(`ค้นถึง ${thDateFull(j.reached)}…`);
      }
      if (cursor) throw new Error("ค้นหาไม่ครบ กดอีกครั้ง");
      for (const id of ids) {
        setOldLab(`กำลังอ่านผล ${added + 1}/${ids.size}…`);
        const j = await call({ action: "finish", id });
        added++; if (j.hold) hold++; else if (j.values !== "done") check++;
      }
      const text = [
        added ? `ดึงผลเก่าเข้าสมุดแล้ว ${added} ฉบับ (ไม่ได้ส่ง LINE)` : already ? "ผลเก่าอยู่ในสมุดครบแล้ว" : `ไม่พบผลเก่าในระบบแล็บ (ค้นย้อนถึง ${from ? thDateFull(from) : "–"})`,
        hold ? `พบโรค ${hold} ฉบับ รอแพทย์แจ้งผล` : null, check ? `ต้องตรวจค่า ${check} ฉบับ กด "ค่าผล"` : null,
        diff.size ? `มีผลที่ HN ตรงแต่ชื่อไม่ตรง ${diff.size} ฉบับ ไม่ได้ดึงเข้า ตรวจกับแล็บ` : null,
      ].filter(Boolean).join(" · ");
      setOldLabNote({ tone: hold || diff.size ? "bad" : added && !check || already ? "ok" : "wait", text });
    } catch (e) { setOldLabNote({ tone: "bad", text: e instanceof Error ? e.message : "ดึงผลไม่สำเร็จ" }); }
    setOldLab(null);
    void load();
  };

  if (!book) {
    return (
      <div className="page hb-page">
        <header className="m-page-head with-back hb-mhead"><BackLink className="m-back" label="กลับ"><Icon name="chevronLeft" size={22} /></BackLink><h1>สมุดสุขภาพ</h1></header>
        <div className="hb-wrap">
          <BackLink className="hb-back hb-dhead"><Icon name="chevronLeft" size={16} />สมุดสุขภาพ</BackLink>
          <p className={failed ? "error" : "muted"}>{failed ?? "กำลังโหลด…"}</p>
        </div>
      </div>
    );
  }

  const today = book.today;
  const toggle = (vn: string, icode: string) => setPicked((cur) => {
    const s = new Set(cur[vn] ?? []);
    if (s.has(icode)) s.delete(icode); else s.add(icode);
    return { ...cur, [vn]: s };
  });
  const startVisit = (v: BookVisit) => {
    const queue = v.lines.filter((l) => picked[v.vn]?.has(l.icode));
    if (!queue.length) return;
    setErr(null);
    setModal({ kind: "visit", visit: v, queue, i: 0, plan: planFor(queue[0], book.personPlans[queue[0].icode], book.presets[queue[0].icode]) });
  };
  const chatId = book.accounts[0]?.conversationId ?? null;
  const ageText = book.age != null ? `${book.age} ปี` : null;
  const subtitle = [`HN ${shortHn(book.hn)}`, ageText, RIGHTS_SHORT(book.rights)].filter(Boolean).join(" · ");
  const accountsText = book.accounts.length
    ? `ใช้สมุดทาง LINE ${book.accounts.length} บัญชี: ${book.accounts.map((a) => `${a.name ?? "ไม่มีชื่อ"} (${a.role === "patient" ? "ตัวเอง" : "ญาติ"})`).join(" · ")}`
    : "ยังไม่ได้ผูก LINE · คนไข้ยังเปิดสมุดไม่ได้";

  return (
    <div className="page hb-page">
      <header className="m-page-head with-back hb-mhead"><BackLink className="m-back" label="กลับ"><Icon name="chevronLeft" size={22} /></BackLink><h1>{book.name}</h1></header>
      <div className="hb-wrap">
        <div className="hb-dhead">
          <BackLink className="hb-back"><Icon name="chevronLeft" size={16} />สมุดสุขภาพ</BackLink>
          <div className="hb-head">
            <div style={{ flex: 1, minWidth: 0 }}>
              <h1>{book.name} <span className="muted">{subtitle}</span></h1>
              <div className="muted small" style={{ marginTop: 4 }}>{accountsText}</div>
              <HeightEdit hn={hn} body={book.body} onSaved={(b) => { setBook(b); flash("บันทึกส่วนสูงแล้ว"); }} />
            </div>
            {canChat && chatId && <Link className="btn ghost" href={`/inbox?c=${chatId}`}><Icon name="chat" size={16} />เปิดแชท</Link>}
          </div>
        </div>
        <div className="muted small hb-mhead">{subtitle} · {book.accounts.length ? `ใช้สมุดทาง LINE ${book.accounts.length} บัญชี` : "ยังไม่ได้ผูก LINE"}</div>

        <div className="hb-grid">
          <div className="hb-col">
            <section className="card hb-card">
              <header><h3>ยาและวัคซีนจาก visit</h3><span className="muted small">ยาที่ได้วิธีใช้จากหมอ ลงสมุดให้เอง</span></header>
              {!book.visits.length && <div className="muted small hb-empty">ไม่มี visit ที่มียาหรือวัคซีนใน 30 วันที่ผ่านมา</div>}
              {book.visits.map((v) => (
                <VisitBox key={v.vn} v={v} today={today} staleDays={book.staleDays} focused={v.vn === focusVn} picked={picked[v.vn] ?? new Set()} busy={busy}
                  onToggle={(ic) => toggle(v.vn, ic)} onStart={() => startVisit(v)}
                  onNone={() => post({ action: "noMeds", vn: v.vn }).then((ok) => ok && flash("บันทึกแล้ว: ไม่มียาที่ต้องบันทึก"))}
                  onReopen={() => post({ action: "reopen", vn: v.vn })}
                  onEdit={() => setEditVn(v.vn)}
                  onVax={(x) => { setErr(null); setModal({ kind: "vaccine", v: null, from: { vn: v.vn, icode: x.icode, drugName: x.drugName }, name: x.name, doseNo: String(x.doseNo), doseAuto: true, doseTotal: "", givenOn: v.date, nextDue: x.nextDue ?? "" }); }}
                  onNoVax={() => post({ action: "noVaccines", vn: v.vn }).then((ok) => ok && flash("บันทึกแล้ว: ไม่ต้องบันทึกวัคซีน"))}
                  onReopenVax={() => post({ action: "reopenVaccines", vn: v.vn })}
                  onLabels={() => setLabels({ vn: v.vn })} />
              ))}
            </section>
            <MedsCard meds={book.meds} today={today} onLabel={(m) => setLabels({ ids: [m.id] })} onCloseAsk={(id) => post({ action: "closeAsk", id }).then((ok) => ok && flash("ปิดคำขอแล้ว"))}
              onAdd={() => { setErr(null); setModal({ kind: "med", med: null, name: "", start: today, plan: { dose: "1 เม็ด", method: "รับประทาน", meal: "after", times: [], prn: false, altDay: false, note: "", days: "", auto: false, code: "", from: null } }); }}
              onEdit={(m) => { setErr(null); setModal({ kind: "med", med: m, name: m.name, start: m.start, plan: { dose: m.dose ?? "", method: m.method ?? "รับประทาน", meal: m.meal, times: m.times, prn: m.prn, altDay: m.altDay, note: m.note ?? "", days: m.end ? String(daysBetween(m.start, m.end)) : "", auto: false, code: "", from: null } }); }} />
            <section className="card hb-card hb-history"><VisitHistoryBlock history={book.history} blurred={false} /></section>
          </div>
          <div className="hb-col">
            <VitalsCard hn={book.hn} vitals={book.vitals} t={book.thresholds} today={today} adherencePct={book.adherence.pct} missed={book.adherence.missed} />
            <PointsCard hn={hn} flash={flash} />
            <section className="card hb-card">
              <header><h3>วัคซีน</h3><button type="button" className="link-btn" onClick={() => { setErr(null); setModal({ kind: "vaccine", v: null, name: "", doseNo: "1", doseAuto: true, doseTotal: "", givenOn: today, nextDue: "" }); }}>+ เพิ่ม</button></header>
              {!book.vaccines.length ? <div className="muted small hb-empty">ยังไม่มีวัคซีนในสมุด</div> : (
                <div className="hb-rows">
                  {book.vaccines.map((v) => (
                    <div key={v.id}>
                      <span className="grow">
                        <b>{v.fullName ?? v.name}</b>{v.fullName && v.fullName !== v.name ? <span className="muted small"> · {v.name}</span> : null} <span className="muted small">เข็ม {v.doseNo}{v.doseTotal ? ` จาก ${v.doseTotal}` : ""}</span>
                        <div className="muted small">{thDateShort(v.givenOn, today)}{v.nextDue && v.nextDue >= today ? ` · เข็ม ${v.doseNo + 1} นัด ${thDateShort(v.nextDue, today)}` : ""} · {v.id.startsWith("his:") ? "จ่ายใน iService" : v.fromAppt ? "จากนัดวัคซีน" : v.source === "clinic" ? "คลินิกบันทึก" : "คนไข้บันทึกเอง"}</div>
                      </span>
                      {v.source === "clinic" && !v.fromAppt
                        ? <button type="button" className="icon-btn" aria-label={`แก้ ${v.name}`} onClick={() => { setErr(null); setModal({ kind: "vaccine", v, name: v.fullName ?? v.name, doseNo: String(v.doseNo), doseTotal: v.doseTotal ? String(v.doseTotal) : "", givenOn: v.givenOn, nextDue: v.nextDue ?? "" }); }}><Icon name="pencil" size={16} /></button>
                        : null}
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="card hb-card">
              <header><h3>ผลแล็บ</h3><button type="button" className="link-btn" disabled={!!oldLab} title="ผลที่ตรวจก่อน 17/11/69 ระบบไม่ได้ดึงมาให้เอง" onClick={() => void pullOldLabs()}>{oldLab ?? "ดึงผลเก่า"}</button></header>
              {oldLabNote && <div className={`lab-note ${oldLabNote.tone}`} role="status">{oldLabNote.text}</div>}
              {!book.labs.length ? <div className="muted small hb-empty">ยังไม่มีผลแล็บ</div> : (
                <div className="hb-rows">
                  {book.labs.map((l) => (
                    <div key={l.id}>
                      <span className="grow"><b>{l.date ? thDateFull(bkkDay(l.date)) : "–"}</b> <span className="muted small">{l.notifiedAt ? `ส่ง LINE ${whenShort(l.notifiedAt, today)}` : "ไม่ได้ส่ง LINE"}</span></span>
                      <span className={`lab-chip ${l.viewedAt ? "ok" : ""}`}>{l.viewedAt ? "คนไข้เปิดแล้ว" : "ยังไม่เปิด"}</span>
                      <span className={`lab-chip ${l.values === "done" ? "ok" : l.values === "review" ? "wait" : l.values === "failed" ? "bad" : ""}`}>{l.values === "done" ? "ค่าขึ้นสมุดแล้ว" : l.values === "review" ? "รอตรวจค่า" : l.values === "failed" ? "อ่านค่าไม่ได้" : "รออ่านค่า"}</span>
                      <button type="button" className="btn ghost small" onClick={() => setLabId(l.id)}>ค่าผล</button>
                      {l.hasPdf ? <a className="btn ghost small" href={`/api/lab-results/${l.id}/pdf`} target="_blank" rel="noopener noreferrer">ดู PDF</a> : <button type="button" className="btn ghost small" disabled>ดู PDF</button>}
                    </div>
                  ))}
                </div>
              )}
            </section>
            {canChat && (
              <section className="card hb-card">
                <header><h3>EKG</h3><button type="button" className="link-btn" onClick={() => setEkg("new")}>+ แนบ EKG</button></header>
                {!book.ekgs.length ? <div className="muted small hb-empty">ยังไม่มีผล EKG</div> : (
                  <div className="hb-rows">
                    {book.ekgs.map((e) => (
                      <div key={e.id}>
                        <span className="grow"><b>{thDateFull(e.examDate)}</b></span>
                        <span className={`lab-chip ${ekgReadingClass(e.reading)}`}>{ekgReadingLabel(e.reading)}</span>
                        <span className={`lab-chip ${ekgSendState(e).cls}`}>{ekgSendState(e).label}</span>
                        <a className="btn ghost small" href={`/api/ekg/${e.id}/file`} target="_blank" rel="noopener noreferrer">ดูไฟล์</a>
                        <button type="button" className="btn ghost small" onClick={() => setEkg(e)}>{e.reading === "pending" ? "ใส่ผลอ่าน" : e.sentAt ? "แก้" : "ส่ง / แก้"}</button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>

      {ekg && <EkgDrawer key={ekg === "new" ? "new" : ekg.id} row={ekg === "new" ? null : ekg} hn={book.hn} onClose={() => setEkg(null)} onChanged={(t) => { flash(t); void load(); }} />}
      {labId && <LabValuesModal id={labId} onClose={() => { setLabId(null); load(); }} />}
      {labels && <LabelDrawer hn={hn} source={labels} onPrinted={() => void load()} onClose={() => { setLabels(null); void load(); }} />}
      {editVn && <MedEditDrawer hn={hn} vn={editVn} name={book.name} onClose={() => setEditVn(null)}
        onSaved={(print) => { const vn = editVn; setEditVn(null); flash("บันทึกแล้ว"); void load(); window.dispatchEvent(new CustomEvent("docdesk:hb-changed")); if (print) setLabels({ vn }); }} />}
      {modal && (
        <div className="hb-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setModal(null); }}>
          {modal.kind === "visit" && (
            <VisitMedForm m={modal} busy={busy} err={err} onPlan={(plan) => setModal({ ...modal, plan })} onClose={() => setModal(null)}
              onSave={async () => {
                const line = modal.queue[modal.i];
                const last = modal.i === modal.queue.length - 1;
                const ok = await post({ action: "recordMed", vn: modal.visit.vn, icode: line.icode, ...planBody(modal.plan), last });
                if (!ok) return;
                if (last) {
                  setModal(null);
                  setPicked((c) => ({ ...c, [modal.visit.vn]: new Set() }));
                  flash(`บันทึกยาแล้ว ${modal.queue.length} รายการ · คนไข้เห็นในสมุดทันที`);
                } else setModal({ ...modal, i: modal.i + 1, plan: planFor(modal.queue[modal.i + 1], book.personPlans[modal.queue[modal.i + 1].icode], book.presets[modal.queue[modal.i + 1].icode]) });
              }} />
          )}
          {modal.kind === "med" && (
            <MedForm m={modal} busy={busy} err={err} onChange={(next) => setModal(next)} onClose={() => setModal(null)}
              onStop={modal.med ? async () => { if (await post({ action: "updateMed", id: modal.med!.id, stop: true })) { setModal(null); flash(`หยุดยา ${modal.med!.name} แล้ว`); } } : undefined}
              onSave={async () => {
                const ok = modal.med
                  ? await post({ action: "updateMed", id: modal.med.id, start: modal.start, ...planBody(modal.plan) })
                  : await post({ action: "addMed", name: modal.name, start: modal.start, ...planBody(modal.plan) });
                if (ok) { setModal(null); flash("บันทึกแล้ว"); }
              }} />
          )}
          {modal.kind === "vaccine" && (
            <VaccineForm m={modal} history={book.vaxHistory} busy={busy} err={err} onChange={(next) => setModal(next)} onClose={() => setModal(null)}
              onRemove={modal.v ? async () => { if (await post({ action: "vaccine", id: modal.v!.id, remove: true, name: modal.name, givenOn: modal.givenOn, doseNo: modal.doseNo })) { setModal(null); flash("ลบแล้ว"); } } : undefined}
              onSave={async () => {
                const body = { action: "vaccine", ...(modal.v ? { id: modal.v.id } : {}), ...(modal.from ? { vn: modal.from.vn, icode: modal.from.icode } : {}), name: modal.name, doseNo: Number(modal.doseNo), doseTotal: modal.doseTotal, givenOn: modal.givenOn, nextDue: modal.nextDue || null };
                if (await post(body)) { setModal(null); flash("บันทึกแล้ว"); }
              }} />
          )}
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

const bkkDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);
const clockBkk = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(11, 16);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000) + 1;
const qtyText = (l: VisitDrugLine) => (l.qty != null ? `× ${Number.isInteger(l.qty) ? l.qty : l.qty.toFixed(1)}${l.unit ? ` ${l.unit}` : ""}` : "");

/** ค่าตั้งต้น: ที่หมอสั่งใน EHP CiS → วิธีใช้ที่คนนี้ได้ครั้งล่าสุด → preset ของยา → ว่าง · จำนวนวันคำนวณจากจำนวนที่จ่าย */
function planFor(l: VisitDrugLine, mine?: RxPlan & { on: string }, preset?: RxPlan): Plan {
  if (l.usage) {
    const base = rxPlan(l.usage, l.unit);
    const days = autoDays(l.qty, l.unit, base.dose, base.times.length, base);
    return { ...base, note: base.note || (l.course ? "รับประทานจนหมด" : ""), days: days ? String(days) : "", auto: true, code: "", from: "rx", rx: l.usage.replace(/^#\s*/, "").replace(/\s+/g, " "), visit: true };
  }
  const src = mine ?? preset;
  const base: RxPlan = src ? { dose: src.dose, method: src.method, meal: src.meal, times: src.times, prn: src.prn, altDay: src.altDay, note: src.note } : guessPlan(null, l.unit);
  const days = autoDays(l.qty, l.unit, base.dose, base.times.length, base);
  return { ...base, note: base.note || (l.course ? "รับประทานจนหมด" : ""), days: days ? String(days) : "", auto: true, code: "", from: mine ? "person" : preset ? "preset" : null, on: mine?.on, visit: true };
}

// ---------------------------------------------------------------------------
function VisitBox({ v, today, staleDays, focused, picked, busy, onToggle, onStart, onNone, onReopen, onEdit, onVax, onNoVax, onReopenVax, onLabels }: {
  v: BookVisit; today: string; staleDays: number; focused: boolean; picked: Set<string>; busy: boolean;
  onToggle: (icode: string) => void; onStart: () => void; onNone: () => void; onReopen: () => void; onEdit: () => void;
  onVax: (x: BookVisitVax) => void; onNoVax: () => void; onReopenVax: () => void; onLabels: () => void;
}) {
  void today;
  const meds = v.lines.filter((l) => !l.vaccine);
  // ยาหมดแล้ว/เก่าเกิน: ไม่เปิดรายการให้ติ๊ก · กด "บันทึก" เปิดเองได้ถ้าต้องการ
  const [force, setForce] = useState(false);
  const skipped = !v.review && !!v.skip && !force;
  const medsOpen = meds.length > 0 && !v.review && !skipped;
  // ฉลากยา: เฉพาะยาที่ติ๊กว่าจ่ายจริงแล้ว · ปุ่มอยู่ที่เดิมเสมอ จางเมื่อไม่มียาให้พิมพ์
  // นับยาที่อยู่ในสมุดจริง (รวมยาที่เจ้าหน้าที่เปลี่ยน/เพิ่ม)
  const printable = v.printable;
  // visit ที่มีหลายวัคซีน: ตัวที่ยังไม่บันทึกมีปุ่มเสมอ จนครบทุกตัว
  const vaxDone = v.vax.filter((x) => x.recordedId || x.inAppt).length;
  const head = (
    <div className="hb-visit-head">
      <b>{thDateFull(v.date)}</b>
      <span className="muted small">{[v.doctor, v.diagnosis].filter(Boolean).join(" · ")}</span>
      {meds.length > 0 && <span className="hb-visit-state">
        <span className={`lab-chip ${skipped ? "" : reviewClass(v.review)}`}>{v.review ? reviewLabel(v.review) : skipped ? skipLabel(v.skip, staleDays) : v.pending ? "รอบันทึก" : "ยังไม่ได้บันทึก"}</span>
        {v.review?.status === "none" && <button type="button" className="link-btn small" disabled={busy} onClick={onReopen}>แก้</button>}
        {skipped && <button type="button" className="link-btn small" disabled={busy} onClick={() => setForce(true)}>บันทึก</button>}
      </span>}
      {v.vitals ? <span className="muted small hb-visit-vitals">วัดที่คลินิก: {v.vitals}</span> : null}
    </div>
  );
  return (
    <div className="hb-visit" id={`visit-${v.vn}`} style={focused ? { borderColor: "var(--blue)" } : undefined}>
      {head}
      {medsOpen && (
        <>
          {meds.map((l) => (
            <label key={l.icode} className={`hb-drug ${l.recorded ? "off" : ""}`}>
              <input type="checkbox" disabled={l.recorded || busy} checked={l.recorded || picked.has(l.icode)} onChange={() => onToggle(l.icode)} />
              <span className="one" title={l.name}>{l.name}</span>
              <span className="muted small">{l.asked ? <span className="lab-chip wait">คนไข้ขอเตือน</span> : null} {l.recorded ? "บันทึกแล้ว" : qtyText(l)}</span>
            </label>
          ))}
          <div className="hb-visit-foot">
            <button type="button" className="btn ghost small" disabled={busy} onClick={onNone}>ไม่มียาที่ต้องบันทึก</button>
            <button type="button" className="btn primary small" disabled={busy || !picked.size} onClick={onStart}>กำหนดวิธีใช้ยา{picked.size ? ` ${picked.size} รายการ` : ""}</button>
          </div>
        </>
      )}
      {v.review?.status === "recorded" && v.lastEdit && (
        <div className="hb-edits">
          {v.lastEdit.changes.map((c, i) => (
            <div key={i}><span className={`lab-chip ${c.kind === "remove" ? "bad" : "wait"}`}>{changeLabel(c)}</span><span className="one" title={changeText(c)}>{changeText(c)}</span></div>
          ))}
        </div>
      )}
      {meds.length > 0 && v.review && (
        <div className="hb-visit-foot">
          {v.review.ehp ? <span className="hb-code-hint warn hb-visit-warn">EHP เปลี่ยนหลังแก้ {v.review.ehp} รายการ · กดแก้ยาเพื่อเลือก</span>
            : v.ehpWait ? <span className="hb-code-hint warn hb-visit-warn">EHP ยังไม่แก้ตาม</span>
            : v.noRx ? <span className="hb-code-hint warn hb-visit-warn">ไม่ได้รับวิธีใช้จาก EHP {v.noRx} รายการ · ใช้ตามครั้งก่อน ตรวจสอบกับ EHP</span> : null}
          {v.review.status === "recorded" && <button type="button" className="btn ghost small" disabled={busy} onClick={onEdit}><Icon name="pencil" />แก้ยา</button>}
          <button type="button" className="btn primary small" disabled={busy || !printable} onClick={onLabels}><Icon name="printer" />{v.review.relabel ? `พิมพ์ใหม่ ${v.review.relabel} รายการ` : `${v.review.printed ? "พิมพ์อีกครั้ง" : "พิมพ์ฉลากยา"}${printable ? ` ${printable} รายการ` : ""}`}</button>
        </div>
      )}
      {v.vax.length > 0 && (
        <div className="hb-vax">
          <div className="hb-vax-head">
            <span className="small"><b>วัคซีน</b></span>
            <span className={`lab-chip ${vaxReviewClass(v.vaxReview)}`}>{!v.vaxReview && vaxDone ? `บันทึกแล้ว ${vaxDone} จาก ${v.vax.length} เข็ม` : vaxReviewLabel(v.vaxReview)}</span>
            {v.vaxReview?.status === "none" && <button type="button" className="link-btn small" disabled={busy} onClick={onReopenVax}>แก้</button>}
          </div>
          {v.vax.filter((x) => v.vaxReview?.status !== "none" || x.recordedId || x.inAppt).map((x) => (
            <div key={x.icode} className="hb-drug hb-vax-row">
              <span className="one" title={x.drugName}>{x.drugName}</span>
              {x.recordedId || x.inAppt
                ? <span className="muted small">{x.recordedId ? "บันทึกแล้ว" : "มีในนัดวัคซีน"}</span>
                : <button type="button" className="btn primary small" disabled={busy} onClick={() => onVax(x)}>บันทึกวัคซีน</button>}
            </div>
          ))}
          {!v.vaxReview && (
            <div className="hb-visit-foot">
              <button type="button" className="btn ghost small" disabled={busy} onClick={onNoVax}>{vaxDone ? "ไม่ต้องบันทึกที่เหลือ" : "ไม่ต้องบันทึกวัคซีน"}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function MedsCard({ meds, today, onAdd, onEdit, onLabel, onCloseAsk }: { meds: BookMed[]; today: string; onAdd: () => void; onEdit: (m: BookMed) => void; onLabel: (m: BookMed) => void; onCloseAsk: (id: string) => void }) {
  return (
    <section className="card hb-card">
      <header><h3>ยาในสมุด</h3><button type="button" className="link-btn" onClick={onAdd}>+ เพิ่มยาเอง</button></header>
      {!meds.length ? <div className="muted small hb-empty">ยังไม่มียาในสมุด</div> : (
        <table className="hb-table">
          <thead><tr><th>ยาและวิธีใช้</th><th>ถึงวันที่</th><th>ที่มา</th><th>เตือน LINE</th><th><span className="sr-only">พิมพ์ฉลาก / แก้</span></th></tr></thead>
          <tbody>
            {meds.map((m) => (
              <tr key={m.id}>
                <td><div className="drug">{m.name}</div><div className="muted small">{m.usage}{m.note ? ` · ${m.note}` : ""}</div>
                  {m.noRx ? <div className="hb-code-hint warn">ไม่ได้รับวิธีใช้จาก EHP · ใช้ตามครั้งก่อน ตรวจสอบกับ EHP</div> : null}
                  {m.patientTimes ? <div className="muted small">คนไข้ย้ายเวลาเตือนเอง</div> : null}
                  {m.asks.map((a) => (
                    <div key={a.id} className="hb-ask"><span className="lab-chip wait">คนไข้ขอแก้</span> <span className="small">{a.note}</span>
                      <button type="button" className="link-btn small" onClick={() => onEdit(m)}>แก้วิธีกิน</button>
                      <button type="button" className="link-btn small" onClick={() => onCloseAsk(a.id)}>ปิดคำขอ</button></div>
                  ))}</td>
                <td className="nowrap">{m.end ? thDateShort(m.end, today) : m.prn ? "เมื่อมีอาการ" : "ใช้ต่อเนื่อง"}</td>
                <td><span className={`lab-chip ${m.source === "clinic" ? "ok" : ""}`}>{m.source === "clinic" ? "คลินิกสั่ง" : "บันทึกเอง"}</span></td>
                <td className="muted nowrap hb-m-hide">{m.remind ? "เปิด" : "ปิด"}</td>
                <td className="nowrap hb-med-acts" style={{ textAlign: "right" }}>
                  <button type="button" className="icon-btn" aria-label={`พิมพ์ฉลาก ${m.name}`} title={m.source === "clinic" && m.icode ? "พิมพ์ฉลากยา" : "พิมพ์ฉลากได้เฉพาะยาที่คลินิกจ่าย"} disabled={m.source !== "clinic" || !m.icode} onClick={() => onLabel(m)}><Icon name="printer" size={16} /></button>
                  {m.source === "clinic"
                    ? <button type="button" className="icon-btn" aria-label={`แก้ ${m.name}`} onClick={() => onEdit(m)}><Icon name="pencil" size={16} /></button>
                    : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
function VisitMedForm({ m, busy, err, onPlan, onClose, onSave }: { m: Extract<Modal, { kind: "visit" }>; busy: boolean; err: string | null; onPlan: (p: Plan) => void; onClose: () => void; onSave: () => void }) {
  const l = m.queue[m.i];
  const last = m.i === m.queue.length - 1;
  return (
    <form className="hb-modal" role="dialog" aria-modal="true" aria-label={`กำหนดวิธีใช้ยา ${l.name}`} onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <h2>กำหนดวิธีใช้ยา · {l.name}</h2>
      <div className="muted small sub">{[l.qty != null ? `จ่าย ${qtyText(l).slice(2)}` : null, `visit ${thDateFull(m.visit.date)}`, `ยาที่ ${m.i + 1} จาก ${m.queue.length}`].filter(Boolean).join(" · ")}{l.usage ? <><br />วิธีใช้ที่หมอสั่ง (EHP): {l.usage}</> : null}</div>
      <PlanFields plan={m.plan} onPlan={onPlan} qty={l.qty} unit={l.unit} start={m.visit.date} />
      {err && <p className="error small" style={{ margin: 0 }}>{err}</p>}
      <div className="hb-actions">
        <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>ยกเลิก</button>
        <button type="submit" className="btn primary" disabled={busy || (!m.plan.times.length && !m.plan.prn)}>{busy ? "กำลังบันทึก…" : last ? "บันทึก" : "บันทึก แล้วไปยาถัดไป"}</button>
      </div>
    </form>
  );
}

function MedForm({ m, busy, err, onChange, onClose, onSave, onStop }: { m: Extract<Modal, { kind: "med" }>; busy: boolean; err: string | null; onChange: (m: Extract<Modal, { kind: "med" }>) => void; onClose: () => void; onSave: () => void; onStop?: () => void }) {
  const [askStop, setAskStop] = useState(false);
  return (
    <form className="hb-modal" role="dialog" aria-modal="true" aria-label={m.med ? `แก้วิธีใช้ยา ${m.med.name}` : "เพิ่มยา"} onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <h2>{m.med ? `แก้วิธีใช้ยา · ${m.med.name}` : "เพิ่มยาที่คลินิกสั่ง"}</h2>
      {!m.med && <label className="hb-field">ชื่อยา<input value={m.name} placeholder="เช่น METFORMIN 500 MG" maxLength={120} autoFocus onChange={(e) => onChange({ ...m, name: e.target.value.toUpperCase() })} /></label>}
      <PlanFields plan={m.plan} onPlan={(plan) => onChange({ ...m, plan })} qty={null} unit={null} start={m.start} />
      <label className="hb-field">เริ่มใช้<DateInput value={m.start} onChange={(v) => v && onChange({ ...m, start: v })} /></label>
      {err && <p className="error small" style={{ margin: 0 }}>{err}</p>}
      <div className="hb-actions">
        {onStop && (askStop
          ? <button type="button" className="btn small danger-solid grow" disabled={busy} onClick={onStop}>ยืนยันหยุดยา</button>
          : <button type="button" className="btn ghost grow" disabled={busy} onClick={() => setAskStop(true)}>หยุดยา</button>)}
        <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>ยกเลิก</button>
        <button type="submit" className="btn primary" disabled={busy || (!m.plan.times.length && !m.plan.prn) || (!m.med && !m.name.trim())}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
      </div>
    </form>
  );
}

function VaccineForm({ m, history, busy, err, onChange, onClose, onSave, onRemove }: { m: Extract<Modal, { kind: "vaccine" }>; history: VaxDose[]; busy: boolean; err: string | null; onChange: (m: Extract<Modal, { kind: "vaccine" }>) => void; onClose: () => void; onSave: () => void; onRemove?: () => void }) {
  const [askRemove, setAskRemove] = useState(false);
  const num = (v: string) => v.replace(/\D/g, "").slice(0, 2);
  // เปลี่ยนชื่อ/วันที่ฉีด: นับเข็มใหม่จากประวัติ · พิมพ์เลขเองแล้วไม่ทับ
  const recount = (x: typeof m) => onChange(x.doseAuto ? { ...x, doseNo: String(nextDoseNo(history, x.from ? vaccineGroupOf(x.from.drugName, x.name) : x.name, x.givenOn)) } : x);
  return (
    <form className="hb-modal" role="dialog" aria-modal="true" aria-label={m.v ? "แก้วัคซีน" : "เพิ่มวัคซีน"} onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <h2>{m.v ? `แก้วัคซีน · ${m.v.name}` : m.from ? "บันทึกวัคซีนจาก visit" : "เพิ่มวัคซีน"}</h2>
      {m.from && <p className="muted small" style={{ margin: 0 }}>ใน iService: {m.from.drugName} · ตรวจและแก้ได้ทุกช่องก่อนบันทึก</p>}
      <label className="hb-field">ชื่อวัคซีน<input value={m.name} placeholder="เช่น ไข้หวัดใหญ่" maxLength={80} autoFocus={!m.v} onChange={(e) => recount({ ...m, name: e.target.value })} /></label>
      <div className="hb-two">
        <label className="hb-field">เข็มที่<input inputMode="numeric" value={m.doseNo} onChange={(e) => onChange({ ...m, doseNo: num(e.target.value), doseAuto: false })} /></label>
        <label className="hb-field">จากทั้งหมด (เข็ม)<input inputMode="numeric" value={m.doseTotal} placeholder="ไม่ระบุ" onChange={(e) => onChange({ ...m, doseTotal: num(e.target.value) })} /></label>
      </div>
      <div className="hb-two">
        <label className="hb-field">วันที่ฉีด<DateInput value={m.givenOn} onChange={(v) => recount({ ...m, givenOn: v })} /></label>
        <label className="hb-field">นัดเข็มถัดไป<DateInput value={m.nextDue} min={m.givenOn ? addDays(m.givenOn, 1) : undefined} placeholder="ไม่นัด" onChange={(v) => onChange({ ...m, nextDue: v })} /></label>
      </div>
      {err && <p className="error small" style={{ margin: 0 }}>{err}</p>}
      <div className="hb-actions">
        {onRemove && (askRemove
          ? <button type="button" className="btn small danger-solid grow" disabled={busy} onClick={onRemove}>ยืนยันลบ</button>
          : <button type="button" className="btn ghost grow" disabled={busy} onClick={() => setAskRemove(true)}>ลบ</button>)}
        <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>ยกเลิก</button>
        <button type="submit" className="btn primary" disabled={busy || !m.name.trim() || !m.givenOn || !m.doseNo}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
function VitalsCard({ hn, vitals: recent, t, today, adherencePct, missed }: { hn: string; vitals: BookVital[]; t: Thresholds; today: string; adherencePct: number | null; missed: number }) {
  const [kind, setKind] = useState<"bp" | "sugar">("bp");
  const [range, setRange] = useState<14 | 30 | 90>(14);
  // 90 วันโหลดเมื่อกดครั้งแรก หน้าเปิดเร็วเท่าเดิม
  const [long, setLong] = useState<BookVital[] | null>(null);
  const [longErr, setLongErr] = useState(false);
  // หน้าอัปเดตเองทุก 15 วินาที: โหลด 90 วันใหม่เฉพาะเมื่อมีค่าเพิ่มหรือถูกลบ กราฟเดิมค้างไว้ระหว่างโหลด
  const stamp = `${recent.length}|${recent[0]?.id ?? ""}`;
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (range !== 90 || loadedFor.current === stamp) return;
    let on = true;
    setLongErr(false);
    fetch(`/api/health-book/staff/${encodeURIComponent(hn)}/vitals`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { if (on) { setLong(j.vitals); loadedFor.current = stamp; } }).catch(() => { if (on) setLongErr(true); });
    return () => { on = false; };
  }, [range, stamp, hn]);
  const vitals = range === 90 ? long ?? recent : recent;
  const from = addDays(today, -(range - 1));
  const list = useMemo(() => vitals.filter((v) => v.kind === kind && bkkDay(v.at) >= from), [vitals, kind, from]);
  const latest = list[0] ?? null;
  const avg = (n: number[]) => (n.length ? Math.round(n.reduce((s, x) => s + x, 0) / n.length) : null);
  // ค่าจากทุกแหล่ง (ที่บ้าน/ที่คลินิก) รวมในกราฟและค่าเฉลี่ย · แหล่งที่วัดดูได้ตอนกดที่จุด
  const avgList = kind === "bp" ? list : list.filter((v) => v.meal === "before");
  const [pick, setPick] = useState<string | null>(null);
  const picked = list.find((v) => v.id === pick) ?? null;
  const avgText = !avgList.length ? "–" : kind === "bp"
    ? `${avg(avgList.map((v) => v.sys ?? 0))}/${avg(avgList.map((v) => v.dia ?? 0))}`
    : String(avg(avgList.map((v) => v.glucose ?? 0)));
  return (
    <section className="card hb-card">
      <header>
        <h3>ความดัน / น้ำตาล</h3>
        <div className="hb-seg" role="group" aria-label="ชนิดค่า">
          <button type="button" className={kind === "bp" ? "on" : ""} aria-pressed={kind === "bp"} onClick={() => setKind("bp")}>ความดัน</button>
          <button type="button" className={kind === "sugar" ? "on" : ""} aria-pressed={kind === "sugar"} onClick={() => setKind("sugar")}>น้ำตาล</button>
        </div>
        <div className="hb-seg" role="group" aria-label="ช่วงเวลา">
          <button type="button" className={range === 14 ? "on" : ""} aria-pressed={range === 14} onClick={() => setRange(14)}>14 วัน</button>
          <button type="button" className={range === 30 ? "on" : ""} aria-pressed={range === 30} onClick={() => setRange(30)}>30 วัน</button>
          <button type="button" className={range === 90 ? "on" : ""} aria-pressed={range === 90} onClick={() => setRange(90)}>90 วัน</button>
        </div>
      </header>
      <div className="hb-stats">
        <div className="hb-stat">
          <span className="muted small">{latest ? `ล่าสุด ${whenShort(latest.at, today).replace(/^วันนี้ /, "")}` : "ล่าสุด"}</span>
          <b>{latest ? (kind === "bp" ? `${latest.sys}/${latest.dia}` : latest.glucose) : "–"}</b>
          {latest ? <><span className={`lab-chip ${levelTone(latest.level)}`}>{levelArrow(latest.level) ? `${levelArrow(latest.level)} ` : ""}{splitLevelLabel(latest.label)[0]}</span>{splitLevelLabel(latest.label)[1] ? <span className="lv-advice">{splitLevelLabel(latest.label)[1]}</span> : null}</> : <span className="muted small">ยังไม่มีค่า</span>}
        </div>
        <div className="hb-stat">
          <span className="muted small">{kind === "bp" ? `เฉลี่ย ${range} วัน` : `เฉลี่ยก่อนอาหาร ${range} วัน`}</span>
          <b>{avgText}</b>
          <span className="muted small">วัด {avgList.length} ครั้ง</span>
        </div>
        <div className="hb-stat">
          <span className="muted small"><span className="hb-wide">รับประทานยาครบ (7 วัน)</span><span className="hb-narrow">ใช้ยาครบ 7 วัน</span></span>
          <b>{adherencePct != null ? `${adherencePct}%` : "–"}</b>
          <span className="muted small">{adherencePct == null ? "ไม่มียาที่ต้องรับประทาน" : missed ? `ขาด ${missed} มื้อ` : "ไม่ขาดมื้อ"}</span>
        </div>
      </div>
      {list.length ? <Chart list={list} kind={kind} t={t} from={from} days={range} picked={pick} onPick={(id) => setPick((cur) => (cur === id ? null : id))} /> : <div className="muted small hb-empty">ยังไม่มีค่า{kind === "bp" ? "ความดัน" : "น้ำตาล"}ใน {range} วัน</div>}
      <div className="hb-legend">
        {kind === "bp" ? <>
          <span><i style={{ background: "var(--blue)" }} />ตัวบน</span>
          <span><i style={{ background: "var(--mint)" }} />ตัวล่าง</span>
          <span>เส้นประ = เกณฑ์ {t.bpHome.highSys}/{t.bpHome.highDia}</span>
        </> : <>
          <span><i style={{ background: "var(--blue)" }} />ก่อนอาหาร</span>
          <span><i style={{ background: "var(--mint)" }} />หลังอาหาร</span>
          <span>เส้นประ = เกณฑ์ {t.sugar.beforeMax} / {t.sugar.afterMax}</span>
        </>}
      </div>
      {picked ? (
        <div className="hb-pick" role="status">
          <b>{kind === "bp" ? `${picked.sys}/${picked.dia}` : `${picked.glucose} mg/dL`}</b>
          <span>{thDateShort(bkkDay(picked.at), today)} {clockBkk(picked.at)} น.</span>
          <span>{picked.source === "clinic" ? "วัดที่คลินิก" : picked.source === "cgm" ? "เครื่องวัดต่อเนื่อง" : "คนไข้วัดเอง"}{kind === "sugar" ? ` · ${picked.meal === "after" ? "หลังอาหาร" : "ก่อนอาหาร"}` : ""}</span>
          <span className={`lab-chip ${levelTone(picked.level)}`}>{levelArrow(picked.level) ? `${levelArrow(picked.level)} ` : ""}{splitLevelLabel(picked.label)[0]}</span>{splitLevelLabel(picked.label)[1] ? <span className="lv-advice">{splitLevelLabel(picked.label)[1]}</span> : null}
        </div>
      ) : range === 90 && !long ? <div className="muted small hb-hint">{longErr ? "โหลด 90 วันไม่สำเร็จ กดเลือกช่วงอื่นแล้วลองใหม่" : "กำลังโหลด 90 วัน…"}</div>
      : list.length ? <div className="muted small hb-hint">กดที่จุดในกราฟเพื่อดูรายละเอียดและแหล่งที่วัด</div> : null}
    </section>
  );
}

/** กราฟเส้นตามวัน: ความดัน (ตัวบน/ตัวล่าง ทุกแหล่งรวมกัน) หรือ น้ำตาล (ก่อน/หลังอาหาร) · เส้นประ = เกณฑ์ */
function Chart({ list, kind, t, from, days, picked, onPick }: { list: BookVital[]; kind: "bp" | "sugar"; t: Thresholds; from: string; days: number; picked: string | null; onPick: (id: string) => void }) {
  const W = 560, H = 170, x0 = 34, x1 = 486;
  const pos = (iso: string) => (Date.parse(iso) - Date.parse(`${from}T00:00:00+07:00`)) / 86400_000;
  const X = (iso: string) => x0 + ((x1 - x0) * Math.min(days, Math.max(0, pos(iso)))) / days;
  const asc = [...list].sort((a, b) => a.at.localeCompare(b.at));
  const home = asc;
  type S = { key: string; color: string; name: string; pts: { id: string; x: number; v: number }[]; th: number };
  const series: S[] = kind === "bp"
    ? [
      { key: "sys", color: "var(--blue)", name: "ตัวบน", pts: home.map((v) => ({ id: v.id, x: X(v.at), v: v.sys ?? 0 })), th: t.bpHome.highSys },
      { key: "dia", color: "var(--mint)", name: "ตัวล่าง", pts: home.map((v) => ({ id: v.id, x: X(v.at), v: v.dia ?? 0 })), th: t.bpHome.highDia },
    ]
    : [
      { key: "b", color: "var(--blue)", name: "ก่อนอาหาร", pts: home.filter((v) => v.meal !== "after").map((v) => ({ id: v.id, x: X(v.at), v: v.glucose ?? 0 })), th: t.sugar.beforeMax },
      { key: "a", color: "var(--mint)", name: "หลังอาหาร", pts: home.filter((v) => v.meal === "after").map((v) => ({ id: v.id, x: X(v.at), v: v.glucose ?? 0 })), th: t.sugar.afterMax },
    ];
  const vals = series.flatMap((s) => [...s.pts.map((p) => p.v), s.th]);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 10) / 10) * 10), hi = Math.ceil((Math.max(...vals) + 10) / 10) * 10;
  const Y = (v: number) => 12 + ((H - 36) * (hi - v)) / Math.max(1, hi - lo);
  // ป้ายวันที่ทุก 2 วัน (30 วัน: ทุก 5 วัน) · วันสุดท้ายมีชื่อเดือน และไม่ให้ป้ายชิดกันเกินไป
  const step = days > 30 ? 15 : days > 14 ? 5 : 2;
  const ticks = Array.from({ length: days }, (_, i) => i).filter((i) => i === days - 1 || (i % step === 0 && i < days - 1 - step / 2)).map((i) => addDays(from, i));
  const last = addDays(from, days - 1);
  return (
    <svg className="hb-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`กราฟ${kind === "bp" ? "ความดัน" : "น้ำตาล"} ${days} วัน`}>
      {series.map((s) => (
        <g key={`th-${s.key}`}>
          <line x1={x0} x2={x1} y1={Y(s.th)} y2={Y(s.th)} stroke={s.color} strokeDasharray="4 4" opacity={0.7} />
          <text x={0} y={Y(s.th) + 4} fontSize={12} fill="var(--muted)">{s.th}</text>
        </g>
      ))}
      {series.map((s) => s.pts.length > 0 && (
        <g key={s.key}>
          {s.pts.length > 1 && <polyline points={s.pts.map((p) => `${p.x.toFixed(1)},${Y(p.v).toFixed(1)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" />}
          {s.pts.map((p) => (
            <g key={p.id} className="hb-dot" role="button" tabIndex={0} aria-label={`ดูรายละเอียด ${p.v}`} aria-pressed={picked === p.id} onClick={() => onPick(p.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(p.id); } }}>
              <circle cx={p.x} cy={Y(p.v)} r={11} fill="transparent" />
              <circle cx={p.x} cy={Y(p.v)} r={picked === p.id ? 5.5 : 3.5} fill={picked === p.id ? s.color : "var(--card)"} stroke={s.color} strokeWidth={2} />
            </g>
          ))}
          <text x={x1 + 10} y={Y(s.pts.at(-1)!.v) - 2} fontSize={12} fontWeight={600} fill={s.color}>{s.name}</text>
          <text x={x1 + 10} y={Y(s.pts.at(-1)!.v) + 13} fontSize={13} fontWeight={700} fill={s.color}>{s.pts.at(-1)!.v}</text>
        </g>
      ))}
      {ticks.map((d) => <text key={d} x={X(`${d}T12:00:00+07:00`)} y={H - 4} textAnchor="middle" fontSize={12} fill="var(--muted)">{d === last ? thDateShort(d, d) : days > 30 ? thDateShort(d, d).slice(0, 5) : Number(d.slice(8))}</text>)}
    </svg>
  );
}


/** ส่วนสูงของคนไข้: แสดง/แก้ (ว่าง = ล้าง) · ถ้ายังไม่กรอกแสดงค่าประมาณจากน้ำหนักและ BMI ของคลินิก */
function HeightEdit({ hn, body, onSaved }: { hn: string; body: PatientBook["body"]; onSaved: (b: PatientBook) => void }) {
  const [v, setV] = useState(body.heightCm != null ? String(body.heightCm) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setV(body.heightCm != null ? String(body.heightCm) : ""); }, [body.heightCm]);
  const dirty = v.trim() !== (body.heightCm != null ? String(body.heightCm) : "");
  const save = async () => {
    setBusy(true); setErr(null);
    const r = await fetch(`/api/health-book/staff/${encodeURIComponent(hn)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "height", height: v.trim() }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (r?.ok && j) onSaved(j); else setErr(j?.error ?? "บันทึกไม่สำเร็จ");
  };
  return (
    <form className="hb-height" onSubmit={(e) => { e.preventDefault(); if (dirty && !busy) save(); }}>
      <label className="small" htmlFor="hb-height-in">ส่วนสูง</label>
      <input id="hb-height-in" inputMode="decimal" value={v} placeholder={body.estimate ? `ประมาณ ${body.estimate}` : "ซม."} onChange={(e) => setV(e.target.value)} aria-label="ส่วนสูง (ซม.)" />
      <span className="muted small">ซม.</span>
      {dirty && <button type="submit" className="btn small" disabled={busy}>บันทึก</button>}
      {err && <span className="small" style={{ color: "var(--danger-ink)" }} role="alert">{err}</span>}
    </form>
  );
}

/** กลับไปหน้าก่อนหน้าจริง ๆ (รายการที่มาจากแท็บ/หน้า/ค้นหา/เรียงอะไรก็ได้ตามเดิม) · เข้ามาตรง ๆ ไม่มีหน้าก่อนหน้า = ไปรายการสมุดสุขภาพ */
function BackLink({ className, label, children }: { className: string; label?: string; children: React.ReactNode }) {
  const router = useRouter();
  const back = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    // รายการบันทึกไว้ว่าเปิดสมุดหน้านี้มาจากรายการ (document.referrer ไม่อัปเดตเมื่อเปลี่ยนหน้าในแอป จึงใช้ไม่ได้)
    let fromList = false;
    try { fromList = sessionStorage.getItem("hb-from-list") === location.pathname; } catch { /* ไม่มี storage */ }
    if (fromList && window.history.length > 1) { e.preventDefault(); router.back(); }
  };
  return <Link href="/health-book" className={className} aria-label={label} onClick={back}>{children}</Link>;
}
