"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dmy } from "@/lib/date-format";
import { EKG_PAGE_SIZE, ekgReadingClass, ekgReadingLabel, ekgSendState, type EkgRow } from "@/lib/ekg-rules";
import { everyVisible } from "@/lib/visible-poll";
import { EkgDrawer } from "../ekg-drawer";
import { LabPager } from "./lab-results-client";
import { useFitRows } from "./use-fit-rows";

interface Data { rows: EkgRow[]; total: number; waitRead: number; waitSend: number }
const shortHn = (hn: string) => hn.replace(/^0+/, "");

const COLS = ["40px", "auto", "12%", "18%", "18%", "120px"];
/** ปุ่มของแถว: ขั้นต่อไปที่ต้องทำ */
const next = (r: EkgRow) => (r.reading === "pending" ? "ใส่ผลอ่าน" : !r.sentAt ? "ส่งผล" : null);

/** แท็บ EKG ในหน้าผลแล็บ: ใหม่สุดก่อน จำนวนแถวพอดีจอ */
export function EkgList({ q, mobile, attach, onAttach, onCount }: { q: string; mobile: boolean; attach: boolean; onAttach: (on: boolean) => void; onCount: (c: { waitRead: number; waitSend: number }) => void }) {
  const box = useRef<HTMLElement | null>(null);
  const fit = useFitRows(box);
  const [d, setD] = useState<Data | null>(null);
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<EkgRow | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { setPage(1); }, [q, fit]);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (fit === null) return;
    const n = ++seq.current;
    const r = await fetch(`/api/ekg?${new URLSearchParams({ q, page: String(page), size: String(fit) })}`).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (n !== seq.current) return;
    setFailed(!j); if (j) { setD(j); onCount(j); }
  }, [q, page, fit, onCount]);
  useEffect(() => { void load(); return everyVisible(() => void load(), 30_000); }, [load]);
  const rows = d?.rows ?? [];
  const no = (i: number) => i + 1;
  const empty = failed ? "โหลดไม่สำเร็จ ลองใหม่อีกครั้ง" : !d ? "กำลังโหลด…" : q ? "ไม่พบผล EKG" : "ยังไม่มีผล EKG";
  const top = (
    <div className="ekg-top">
      <span className="muted small">{d ? `รอแพทย์อ่าน ${d.waitRead} · อ่านแล้วยังไม่ส่ง ${d.waitSend}` : ""}</span>
      <button type="button" className="btn primary" onClick={() => onAttach(true)}>แนบ EKG</button>
    </div>
  );
  return (
    <>
      {mobile && top}
      {mobile ? (
        <section className="m-card lab-m-list">
          {!rows.length && <div className="muted small">{empty}</div>}
          {rows.map((r, i) => (
            <div key={r.id} className="lab-m-item" onClick={() => setOpen(r)}>
              <div className="lab-m-top"><span className="lab-m-name"><span className="lab-no">{no(i)}.</span> {r.name ?? "–"}<span className="muted"> · HN {shortHn(r.hn)}</span></span><span className="lab-m-date">{dmy(r.examDate)}</span></div>
              <div className="lab-m-meta"><span className={`lab-chip ${ekgReadingClass(r.reading)}`}>{ekgReadingLabel(r.reading)}</span>{r.reading !== "pending" && <span className={`lab-chip ${ekgSendState(r).cls}`}>{ekgSendState(r).label}</span>}</div>
            </div>
          ))}
        </section>
      ) : (
        <section ref={box} className="card lab-results-list">
          {!rows.length ? <div className="muted small">{empty}</div> : (
            <div className="report-table-wrap">
              <table className="report-table lab-table hb-fixed">
                <colgroup>{COLS.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
                <thead><tr><th scope="col" className="lab-no-col">#</th><th scope="col">คนไข้</th><th scope="col">วันที่ตรวจ</th><th scope="col">แพทย์อ่านผล</th><th scope="col">ส่งให้คนไข้</th><th scope="col" className="lab-pdf-col"><span className="sr-only">ไฟล์ผล</span></th></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={r.id} className="lab-click" onClick={() => setOpen(r)}>
                    <td className="lab-no-col lab-no">{no(i)}</td>
                    <td className="lab-who"><button type="button" className="lab-open" onClick={(e) => { e.stopPropagation(); setOpen(r); }}>{r.name ?? "–"}</button><span className="muted small"> · HN {shortHn(r.hn)}</span></td>
                    <td>{dmy(r.examDate)}</td>
                    <td><span className={`lab-chip ${ekgReadingClass(r.reading)}`}>{ekgReadingLabel(r.reading)}</span></td>
                    <td>{r.reading === "pending" ? <span className="muted">–</span> : <span className={`lab-chip ${ekgSendState(r).cls}`}>{ekgSendState(r).label}</span>}</td>
                    <td className="lab-pdf-col" onClick={(e) => e.stopPropagation()}>{next(r)
                      ? <button type="button" className="btn small hb-act primary" onClick={() => setOpen(r)}>{next(r)}</button>
                      : <a className="btn small hb-act ghost" href={`/api/ekg/${r.id}/file`} target="_blank" rel="noopener noreferrer">ดูไฟล์</a>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <LabPager page={page} total={d?.total ?? 0} size={fit ?? EKG_PAGE_SIZE} loading={!d} onPage={setPage} label="แบ่งหน้าผล EKG" />
      {(open || attach) && <EkgDrawer key={attach ? "new" : open!.id} row={attach ? null : open} onClose={() => { setOpen(null); onAttach(false); }} onChanged={(t) => { setToast(t); setTimeout(() => setToast(null), 3500); void load(); }} />}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
