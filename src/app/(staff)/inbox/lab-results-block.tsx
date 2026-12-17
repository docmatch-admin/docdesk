"use client";

import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { chatBundle } from "@/lib/chat-bundle";
import { NOTIFY_LABEL, type LabResult } from "@/lib/lab-results-rules";

/** ผลแล็บของคนไข้ที่ผูกกับแชทนี้ (แผงขวา) — ไม่มีผลก็ไม่แสดงบล็อก · ข้อมูลนี้ไม่เข้า AI */
export function LabResultsBlock({ conversationId, blurred }: { conversationId: string; blurred: boolean }) {
  const [rows, setRows] = useState<LabResult[]>([]);

  useEffect(() => {
    let alive = true;
    setRows([]);
    // ตอนเปิดแชทใช้ข้อมูลชุดเดียวกับห้องแชท ถ้าไม่ได้จึงโหลดเอง
    chatBundle(conversationId).then((b) => {
      if (!alive) return;
      if (b?.labResults) return setRows(b.labResults as LabResult[]);
      fetch(`/api/lab-results?conversation=${encodeURIComponent(conversationId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (alive) setRows(j?.results ?? []); })
        .catch(() => {});
    });
    return () => { alive = false; };
  }, [conversationId]);

  if (!rows.length) return null;
  // บรรทัดเดียว: วันที่ + ปุ่มดู PDF (เปิดแท็บใหม่ ไม่ออกจากแชท) · ผูก LINE แล้วและส่งแล้ว = ไม่ต้องบอกสถานะ · แจ้งเตือนเฉพาะที่ยังไม่ได้ส่ง
  const r = rows[0];
  const day = r.order_datetime
    ? new Intl.DateTimeFormat("th-TH", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(r.order_datetime))
    : "–";
  const warn = r.notify_status === "sent" || r.notify_status === "skipped" ? null : NOTIFY_LABEL[r.notify_status];
  return (
    <div className={`lab-latest-wrap ${blurred ? "sensitive-blur" : ""}`}>
      <h3>ผลแล็บ</h3>
      <div className="lab-latest">
        <span className="lab-latest-date num">{day}{r.version_number > 1 ? " · แก้ไข" : ""}</span>
        {warn && <span className={`lab-latest-status ${r.notify_status}`} title={r.notify_error ?? undefined}>{warn}</span>}
        {r.pdf_path
          ? <a className="btn outline small lab-latest-pdf" href={`/api/lab-results/${r.id}/pdf`} target="_blank" rel="noopener noreferrer"><Icon name="file" size={15} />ดู PDF</a>
          : <span className="lab-latest-status">ยังไม่มีไฟล์</span>}
      </div>
    </div>
  );
}
