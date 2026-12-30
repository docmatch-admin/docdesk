"use client";

import { dmyAt } from "@/lib/date-format";
import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { chatBundle } from "@/lib/chat-bundle";
import { dmy } from "@/lib/date-format";
import { ekgReadingLabel, ekgSendState, type EkgRow } from "@/lib/ekg-rules";
import { NOTIFY_LABEL, type LabResult } from "@/lib/lab-results-rules";

/** ผลแล็บของคนไข้ที่ผูกกับแชทนี้ (แผงขวา) — ไม่มีผลก็ไม่แสดงบล็อก · ข้อมูลนี้ไม่เข้า AI */
export function LabResultsBlock({ conversationId, blurred }: { conversationId: string; blurred: boolean }) {
  const [rows, setRows] = useState<LabResult[]>([]);
  const [ekgs, setEkgs] = useState<EkgRow[]>([]);
  // พับเหลือแค่หัวข้อได้ (จำในเบราว์เซอร์ของเจ้าหน้าที่) เหมือนประวัติที่คลินิก
  const [folded, setFolded] = useState(false);
  useEffect(() => { try { setFolded(localStorage.getItem("dd-lab-fold") === "1"); } catch {} }, []);
  const fold = () => { const n = !folded; setFolded(n); try { localStorage.setItem("dd-lab-fold", n ? "1" : "0"); } catch {} };

  useEffect(() => {
    let alive = true;
    setRows([]); setEkgs([]);
    // ตอนเปิดแชทใช้ข้อมูลชุดเดียวกับห้องแชท ถ้าไม่ได้จึงโหลดเอง
    chatBundle(conversationId).then((b) => {
      if (!alive) return;
      setEkgs((b?.ekgs as EkgRow[] | undefined) ?? []);
      if (b?.labResults) return setRows(b.labResults as LabResult[]);
      fetch(`/api/lab-results?conversation=${encodeURIComponent(conversationId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (alive) setRows(j?.results ?? []); })
        .catch(() => {});
    });
    return () => { alive = false; };
  }, [conversationId]);

  if (!rows.length && !ekgs.length) return null;
  // บรรทัดเดียว: วันที่ + ปุ่มดู PDF (เปิดแท็บใหม่ ไม่ออกจากแชท) · ผูก LINE แล้วและส่งแล้ว = ไม่ต้องบอกสถานะ · แจ้งเตือนเฉพาะที่ยังไม่ได้ส่ง
  const r = rows[0] as LabResult | undefined, e = ekgs[0] as EkgRow | undefined;
  const day = r?.order_datetime
    ? dmyAt(r.order_datetime)
    : "–";
  const warn = !r || r.notify_status === "sent" || r.notify_status === "skipped" ? null : NOTIFY_LABEL[r.notify_status];
  return (
    <div className={`lab-latest-wrap ${blurred ? "sensitive-blur" : ""}`}>
      <div className="visit-head">
        <span className="visit-fold-title">
          <button type="button" className="icon-btn visit-fold" aria-expanded={!folded} aria-label={`${folded ? "ขยาย" : "พับเก็บ"} ผลแล็บ`} onClick={fold}>
            <Icon name={folded ? "chevronRight" : "chevronDown"} size={16} />
          </button>
          <h3>ผลแล็บ</h3>
        </span>
      </div>
      {!folded && r && (
        <div className="lab-latest">
          <span className="lab-latest-date num">{day}{r.version_number > 1 ? " · แก้ไข" : ""}</span>
          {warn && <span className={`lab-latest-status ${r.notify_status}`} title={r.notify_error ?? undefined}>{warn}</span>}
          {r.pdf_path
            ? <a className="link-btn lab-latest-pdf" href={`/api/lab-results/${r.id}/pdf`} target="_blank" rel="noopener noreferrer"><Icon name="file" size={13} />PDF</a>
            : <span className="lab-latest-status">ยังไม่มีไฟล์</span>}
        </div>
      )}
      {!folded && e && (
        <div className="lab-latest">
          <span className="lab-latest-date num">EKG {dmy(e.examDate)} · {ekgReadingLabel(e.reading)}</span>
          {!e.sentAt && <span className={`lab-latest-status ${e.sendError ? "failed" : ""}`}>{e.reading === "pending" ? "" : ekgSendState(e).label}</span>}
          <a className="link-btn lab-latest-pdf" href={`/api/ekg/${e.id}/file`} target="_blank" rel="noopener noreferrer"><Icon name="file" size={13} />ไฟล์</a>
        </div>
      )}
    </div>
  );
}
