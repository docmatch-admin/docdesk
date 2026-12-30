"use client";

import { useEffect, useRef, useState } from "react";
import { DateInput } from "@/components/date-input";
import { bangkokToday } from "@/lib/appointment-rules";
import { dmy, dmyTimeAt } from "@/lib/date-format";
import { EKG_MAX_IMAGES, EKG_NOTE_MAX, EKG_READINGS, ekgReadingClass, ekgReadingLabel, ekgSendState, type EkgReading, type EkgRow } from "@/lib/ekg-rules";
import { uploadStaffImage } from "@/lib/upload-client";
import { Icon } from "./icons";

const shortHn = (hn: string) => hn.replace(/^0+/, "");
const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

async function post(body: Record<string, unknown>) {
  const r = await fetch("/api/ekg", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  if (!r?.ok || !j) throw new Error(j?.error ?? "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง");
  return j;
}

/** แนบ EKG ใหม่ (row = null) หรือดู/แก้ผลอ่าน/ส่ง LINE/ลบ (row) · drawer ขวาเหมือนผลแล็บ */
export function EkgDrawer({ row: first, hn: fixedHn, onClose, onChanged }: { row: EkgRow | null; hn?: string; onClose: () => void; onChanged: (text: string) => void }) {
  const [row, setRow] = useState(first);
  const [hn, setHn] = useState(first?.hn ?? fixedHn ?? "");
  const [who, setWho] = useState<{ hn: string; name: string | null } | null>(first ? { hn: first.hn, name: first.name } : null);
  const [ok, setOk] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [date, setDate] = useState(first?.examDate ?? bangkokToday());
  const [reading, setReading] = useState<EkgReading>(first?.reading ?? "pending");
  const [note, setNote] = useState(first?.note ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState<"send" | "delete" | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const today = bangkokToday();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy && !files.length) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy, files.length]);

  // ชื่อของ HN ที่ใส่: ต้องเห็นและติ๊กยืนยันก่อนบันทึก
  useEffect(() => {
    if (row) return;
    setOk(false); setWho(null);
    const h = hn.replace(/\D/g, "");
    if (!h) return;
    let alive = true;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/ekg?patient=${h}`).catch(() => null);
      const j = r?.ok ? await r.json().catch(() => null) : null;
      if (alive) setWho(j ?? { hn: h, name: null });
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [hn, row]);

  const pick = (list: FileList | null) => {
    setErr(null);
    const add = [...(list ?? [])];
    if (!add.length) return;
    const pdf = add.find(isPdf);
    if (pdf) { setFiles([pdf]); if (add.length > 1 || files.length) setErr("แนบ PDF ได้ครั้งละ 1 ไฟล์ ไม่ปนกับรูป"); if (pdf.size > 25 * 1024 * 1024) { setFiles([]); setErr("ไฟล์ PDF ใหญ่เกิน 25MB"); } return; }
    if (add.some((f) => f.size > 10 * 1024 * 1024)) return setErr("รูปใหญ่เกิน 10MB");
    const next = [...files.filter((f) => !isPdf(f)), ...add];
    if (next.length > EKG_MAX_IMAGES) setErr(`แนบได้ไม่เกิน ${EKG_MAX_IMAGES} รูป`);
    setFiles(next.slice(0, EKG_MAX_IMAGES));
  };
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErr(null);
    try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ"); }
    setBusy(null);
  };
  const add = () => run("กำลังอัปโหลด…", async () => {
    const paths: string[] = [];
    for (const [i, f] of files.entries()) { if (files.length > 1) setBusy(`กำลังอัปโหลด ${i + 1}/${files.length}…`); paths.push(await uploadStaffImage(f)); }
    setBusy("กำลังบันทึก…");
    const j = await post({ action: "add", hn: who!.hn, confirmName: who!.name, files: paths, examDate: date, reading, note });
    setFiles([]); setRow(j.row); setNote(j.row.note ?? "");
    onChanged("บันทึกผล EKG แล้ว");
  });
  const dirty = !!row && (date !== row.examDate || reading !== row.reading || note.trim() !== (row.note ?? ""));
  const edit = () => run("กำลังบันทึก…", async () => { const j = await post({ action: "edit", id: row!.id, examDate: date, reading, note }); setRow(j.row); onChanged(row!.sentAt ? "บันทึกแล้ว ต้องกดส่งให้คนไข้ใหม่" : "บันทึกแล้ว"); });
  const send = () => run("กำลังส่ง…", async () => { setAsk(null); const j = await post({ action: "send", id: row!.id }); setRow(j.row); onChanged(`ส่งผล EKG ทาง LINE แล้ว${j.accounts > 1 ? ` ${j.accounts} บัญชี` : ""}`); });
  const del = () => run("กำลังลบ…", async () => { await post({ action: "delete", id: row!.id }); onChanged("ลบผล EKG แล้ว"); onClose(); });

  const missing = !who ? "ใส่ HN ของคนไข้" : !who.name ? "ไม่พบ HN นี้ในระบบ" : !files.length ? "เลือกไฟล์ผล EKG" : !date ? "เลือกวันที่ตรวจ" : !ok ? "ติ๊กยืนยันชื่อคนไข้" : null;
  const sendWhy = !row ? null : dirty ? "บันทึกที่แก้ก่อน แล้วจึงส่ง" : row.reading === "pending" ? "แพทย์ยังไม่ได้อ่านผล ส่งไม่ได้" : row.sentAt ? `ส่งแล้ว ${dmyTimeAt(row.sentAt)} · กดเพื่อส่งซ้ำได้` : row.sendError ? `ส่งไม่สำเร็จ: ${row.sendError}` : "คนไข้ยังไม่เห็นผลนี้จนกว่าจะกดส่ง";

  return (
    <div className="drawer-overlay" onClick={() => { if (!busy && !files.length && !dirty) onClose(); }}>
      <aside className="drawer ekg" role="dialog" aria-modal="true" aria-label="ผล EKG" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>{row ? "ผล EKG" : "แนบผล EKG"}</h2>
          <button type="button" className="icon-btn" aria-label="ปิด" disabled={!!busy} onClick={onClose}><Icon name="x" /></button>
        </header>
        <div className="drawer-body">
          {row ? (
            <div className="drawer-summary">
              <div className="drawer-name">{row.name ?? "–"}<span className="muted small"> · HN {shortHn(row.hn)}</span></div>
              <div className="muted small">ตรวจ {dmy(row.examDate)}{row.pages ? ` · ${row.pages} หน้า` : ""}</div>
              <div className="drawer-chips">
                <span className={`lab-chip ${ekgReadingClass(row.reading)}`}>{ekgReadingLabel(row.reading)}</span>
                <span className={`lab-chip ${ekgSendState(row).cls}`}>{ekgSendState(row).label}</span>
              </div>
            </div>
          ) : (
            <>
              {!fixedHn && <label className="hb-field">HN คนไข้<input inputMode="numeric" autoFocus placeholder="เช่น 4807" value={hn} onChange={(e) => setHn(e.target.value.replace(/\D/g, "").slice(0, 9))} /></label>}
              <div className="hb-field">ไฟล์ผล
                <input ref={picker} type="file" hidden multiple accept="image/*,.heic,.heif,application/pdf,.pdf" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
                {files.length > 0 && (
                  <ol className="ekg-files">{files.map((f, i) => (
                    <li key={`${f.name}${i}`}><span className="hb-one">{files.length > 1 ? `หน้า ${i + 1} · ` : ""}{f.name}</span>
                      <button type="button" className="icon-btn" aria-label={`เอา ${f.name} ออก`} disabled={!!busy} onClick={() => setFiles(files.filter((_, k) => k !== i))}><Icon name="x" size={16} /></button></li>
                  ))}</ol>
                )}
                <button type="button" className="btn ghost" disabled={!!busy} onClick={() => picker.current?.click()}>{files.length && !isPdf(files[0]) ? "เพิ่มรูปหน้าถัดไป" : files.length ? "เปลี่ยนไฟล์" : "ถ่ายรูป หรือเลือกไฟล์"}</button>
                <span className="muted small">รูปไม่เกิน {EKG_MAX_IMAGES} หน้า หรือ PDF 1 ไฟล์</span>
              </div>
            </>
          )}

          {row && <a className="btn ghost ekg-open" href={`/api/ekg/${row.id}/file`} target="_blank" rel="noopener noreferrer">ดูไฟล์</a>}

          <label className="hb-field">วันที่ตรวจ<DateInput value={date} max={today} disabled={!!busy} onChange={setDate} /></label>
          <div className="hb-field">ผลอ่านของแพทย์
            <div className="ekg-read" role="radiogroup" aria-label="ผลอ่านของแพทย์">
              {EKG_READINGS.map((x) => <button key={x.key} type="button" role="radio" aria-checked={reading === x.key} className={`btn small ${reading === x.key ? "primary" : "ghost"}`} disabled={!!busy} onClick={() => setReading(x.key)}>{x.label}</button>)}
            </div>
          </div>
          <label className="hb-field">หมายเหตุ (คนไข้เห็นเมื่อส่งผล)<textarea rows={3} maxLength={EKG_NOTE_MAX} value={note} disabled={!!busy} onChange={(e) => setNote(e.target.value)} /></label>

          {!row && who && (who.name
            ? <label className="ekg-confirm"><input type="checkbox" checked={ok} disabled={!!busy} onChange={(e) => setOk(e.target.checked)} /><span>ตรวจชื่อบนใบ EKG แล้ว เป็นของ <b>{who.name}</b> HN {shortHn(who.hn)}</span></label>
            : <div className="lab-note bad">ไม่พบ HN {shortHn(who.hn)} ในระบบ</div>)}

          {err && <div className="lab-note bad" role="alert">{err}</div>}
          {!row ? (
            <>
              <button type="button" className="btn primary ekg-open" disabled={!!busy || !!missing} onClick={add}>{busy ?? "บันทึกผล EKG"}</button>
              <p className="muted small lab-drawer-why">{missing ?? "บันทึกแล้วคนไข้ยังไม่เห็น จนกว่าจะกดส่ง"}</p>
            </>
          ) : (
            <>
              <div className="lab-drawer-actions">
                <button type="button" className="btn ghost" disabled={!!busy || !dirty || !date} onClick={edit}>บันทึกที่แก้</button>
                <button type="button" className="btn primary" disabled={!!busy || dirty || row.reading === "pending"} onClick={() => setAsk("send")}>ส่งทาง LINE</button>
              </div>
              <p className="muted small lab-drawer-why">{busy ?? (dirty && row.sentAt ? "ผลนี้ส่งแล้ว ถ้าบันทึกที่แก้ คนไข้จะไม่เห็นผลจนกว่าจะกดส่งใหม่" : sendWhy)}</p>
              {ask && (
                <section className={`lab-drawer-box ${ask === "delete" || row.reading === "see_doctor" ? "bad" : "warn"}`}>
                  <b>{ask === "delete" ? "ลบผล EKG นี้?" : `ส่งผล "${ekgReadingLabel(row.reading)}" ให้ ${row.name ?? "คนไข้"}?`}</b>
                  <span className="small">{ask === "delete" ? "คนไข้และเจ้าหน้าที่จะไม่เห็นผลนี้อีก ระบบเก็บประวัติว่าใครลบ" : "คนไข้จะเห็นไฟล์ ผลอ่าน และหมายเหตุ ในสมุดสุขภาพ"}</span>
                  <div className="drawer-actions">
                    <button type="button" className={`btn small ${ask === "delete" ? "danger" : "primary"}`} disabled={!!busy} onClick={ask === "delete" ? del : send}>{ask === "delete" ? "ลบ" : "ส่งเลย"}</button>
                    <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => setAsk(null)}>ยกเลิก</button>
                  </div>
                </section>
              )}
              <button type="button" className="link-btn danger-link ekg-del" disabled={!!busy} onClick={() => setAsk("delete")}>ลบผลนี้</button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
