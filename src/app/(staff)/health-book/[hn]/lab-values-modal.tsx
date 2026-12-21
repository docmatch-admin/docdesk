"use client";

import { dmyAt } from "@/lib/date-format";
import { useCallback, useEffect, useState } from "react";
import { sectionsOf } from "@/lib/lab-values-rules";
import { levelTone } from "@/lib/health-book-rules";
import type { StaffLabValue } from "@/lib/lab-values-store";

interface Data { id: string; status: "done" | "review" | "failed" | null; error: string | null; values: StaffLabValue[]; hold?: boolean; released?: string | null }
interface Draft { name: string; value: string; flag: string; ref: string; unit: string }
const FLAGS = ["", "H", "L", "HH", "LL", "A"];
const empty: Draft = { name: "", value: "", flag: "", ref: "", unit: "" };
const levelClass = (l: StaffLabValue["level"]) => (l === "ok" ? "" : `lv-${levelTone(l)}`);

/** ดู/แก้ค่าผลแล็บที่อ่านจาก PDF · ค่าขึ้นสมุดคนไข้ทันทีเมื่อ HN/ชื่อตรง · แก้แล้วคนไข้เห็นค่าที่แก้ */
export function LabValuesModal({ id, onClose }: { id: string; onClose: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ id: string | null; d: Draft } | null>(null);

  const call = useCallback(async (body?: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    const r = await fetch(`/api/lab-results/${id}/values`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (r?.ok && j) { setData(j); return true; }
    setErr(j?.error ?? "ทำรายการไม่สำเร็จ"); return false;
  }, [id]);
  useEffect(() => { call(); }, [call]);

  const save = async () => {
    if (!edit) return;
    const ok = await call(edit.id ? { action: "edit", valueId: edit.id, ...edit.d } : { action: "add", ...edit.d });
    if (ok) setEdit(null);
  };
  const field = (k: keyof Draft, label: string, extra?: string) => (
    <label className={`hb-field ${extra ?? ""}`}>{label}<input value={edit!.d[k]} onChange={(e) => setEdit({ ...edit!, d: { ...edit!.d, [k]: e.target.value } })} /></label>
  );

  return (
    <div className="hb-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="hb-modal lab-vals" role="dialog" aria-modal="true" aria-label="ค่าผลแล็บ">
        <h2>ค่าผลแล็บ</h2>
        {data?.status === "done" && <div className="muted small">ขึ้นสมุดสุขภาพของคนไข้แล้ว · อ่านจากภาพ PDF โดยอัตโนมัติ กรุณาเทียบกับ PDF เมื่อแก้ไข</div>}
        {data?.status === "review" && <div className="lab-note wait">ยังไม่ขึ้นสมุด: {data.error ?? "รอเจ้าหน้าที่ตรวจ"}</div>}
        {data?.status === "failed" && <div className="lab-note bad">อ่านค่าไม่สำเร็จ: {data.error}</div>}
        {!data?.status && data && <div className="muted small">ยังไม่ได้อ่านค่าจากไฟล์นี้</div>}
        {data?.hold && !data.released && (
          <div className="lab-note bad lab-hold">
            <span><b>พบโรค: แพทย์ต้องแจ้งผลเอง</b> คนไข้ได้ข้อความ "ผลตรวจออกแล้ว กรุณามาพบแพทย์" ยังไม่เห็นค่าและ PDF</span>
            <button type="button" className="btn small" disabled={busy} onClick={() => { if (confirm("แพทย์แจ้งผลกับคนไข้แล้ว? คนไข้จะเห็นค่าและ PDF ในสมุดสุขภาพ")) call({ action: "release" }); }}>แพทย์แจ้งผลแล้ว</button>
          </div>
        )}
        {data?.hold && data.released && <div className="muted small">พบโรค · แพทย์แจ้งผลแล้ว {dmyAt(data.released)} คนไข้เห็นผลในสมุดแล้ว</div>}
        {err && <div className="lab-note bad" role="alert">{err}</div>}
        {!data ? <div className="muted small">กำลังโหลด…</div> : (
          <div className="lab-vals-list">
            {sectionsOf(data.values).map((g, gi) => (
              <div key={gi}>
                {g.section && <div className="lab-vals-sec">{g.section}</div>}
                {g.rows.map((v) => edit?.id === v.id ? (
                  <div key={v.id} className="lab-vals-edit">
                    {field("name", "รายการ", "wide")}{field("value", "ผล")}
                    <label className="hb-field">เครื่องหมาย<select value={edit.d.flag} onChange={(e) => setEdit({ ...edit, d: { ...edit.d, flag: e.target.value } })}>{FLAGS.map((f) => <option key={f} value={f}>{f || "ไม่มี"}</option>)}</select></label>
                    {field("ref", "ค่าอ้างอิง")}{field("unit", "หน่วย")}
                    <div className="lab-vals-actions"><button type="button" className="btn small" disabled={busy} onClick={save}>บันทึก</button><button type="button" className="btn ghost small" onClick={() => setEdit(null)}>ยกเลิก</button></div>
                  </div>
                ) : (
                  <div key={v.id} className="lab-vals-row">
                    <span className="n">{v.name}{v.edited && <span className="muted small"> (แก้แล้ว)</span>}</span>
                    <b className={`r ${levelClass(v.level)}`}>{v.value}{v.flag ? ` ${v.flag}` : ""}</b>
                    <span className="muted small u">{[v.unit, v.ref ? `อ้างอิง ${v.ref}` : null].filter(Boolean).join(" · ")}</span>
                    <span className="a">
                      <button type="button" className="icon-btn" aria-label={`แก้ ${v.name}`} onClick={() => setEdit({ id: v.id, d: { name: v.name, value: v.value, flag: v.flag ?? "", ref: v.ref ?? "", unit: v.unit ?? "" } })}>แก้</button>
                      <button type="button" className="icon-btn" aria-label={`ลบ ${v.name}`} disabled={busy} onClick={() => { if (confirm(`ลบ ${v.name}?`)) call({ action: "delete", valueId: v.id }); }}>ลบ</button>
                    </span>
                  </div>
                ))}
              </div>
            ))}
            {edit && edit.id === null && (
              <div className="lab-vals-edit">{field("name", "รายการ", "wide")}{field("value", "ผล")}
                <label className="hb-field">เครื่องหมาย<select value={edit.d.flag} onChange={(e) => setEdit({ ...edit, d: { ...edit.d, flag: e.target.value } })}>{FLAGS.map((f) => <option key={f} value={f}>{f || "ไม่มี"}</option>)}</select></label>
                {field("ref", "ค่าอ้างอิง")}{field("unit", "หน่วย")}
                <div className="lab-vals-actions"><button type="button" className="btn small" disabled={busy} onClick={save}>เพิ่ม</button><button type="button" className="btn ghost small" onClick={() => setEdit(null)}>ยกเลิก</button></div>
              </div>
            )}
            {!data.values.length && !edit && <div className="muted small">ไม่มีรายการ</div>}
          </div>
        )}
        <div className="lab-vals-foot">
          <button type="button" className="btn ghost small" disabled={busy} onClick={() => setEdit({ id: null, d: empty })}>เพิ่มรายการ</button>
          <button type="button" className="btn ghost small" disabled={busy} onClick={() => { if (confirm("อ่านใหม่จาก PDF จะแทนค่าทั้งหมด รวมที่แก้ไว้ ต้องการต่อหรือไม่")) call({ action: "reread" }); }}>อ่านใหม่จาก PDF</button>
          <a className="btn ghost small" href={`/api/lab-results/${id}/pdf`} target="_blank" rel="noopener noreferrer">ดู PDF</a>
          <span className="grow" />
          {data?.status === "done"
            ? <button type="button" className="btn ghost small" disabled={busy} onClick={() => call({ action: "hide" })}>ซ่อนจากสมุดคนไข้</button>
            : data?.values.length ? <button type="button" className="btn small" disabled={busy} onClick={() => call({ action: "approve" })}>ยืนยันให้ขึ้นสมุด</button> : null}
          <button type="button" className="btn small" onClick={onClose}>ปิด</button>
        </div>
      </div>
    </div>
  );
}
