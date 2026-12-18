"use client";

import { dmy } from "@/lib/date-format";
import { useEffect, useState } from "react";
import type { AttendanceRange, AttendanceSummary } from "@/lib/attendance-rules";
import { thaiShortDate } from "@/lib/appointment-rules";
import { shortHn } from "./new-appointment";
import { MissedReschedule } from "./missed-reschedule";
import { bangkokToday } from "@/lib/appointment-rules";

const RANGES: [AttendanceRange, string][] = [["7", "7 วัน"], ["30", "30 วัน"], ["month", "เดือนนี้"]];
const PREV_LABEL: Record<AttendanceRange, string> = { "7": "7 วันก่อน", "30": "30 วันก่อน", month: "เดือนก่อน" };
const WEEKDAY = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const weekday = (d: string) => WEEKDAY[new Date(`${d}T12:00:00Z`).getUTCDay()];
const BAR_MAX_PX = 64;
/** "15 ธ.ค." (ตามแบบ: ไม่มีวันในสัปดาห์และปี) */
const dayMonth = (d: string) => dmy(d);
/** ชื่อเหตุผลนัดแบบสั้นให้อยู่บรรทัดเดียว: "โรคเรื้อรัง-รับยาต่อเนื่อง" → "โรคเรื้อรัง" · วัคซีน → "วัคซีน เข็ม 4/5" */
const shortPurpose = (purpose: string, series: string | null) =>
  /วัคซีน/.test(purpose) ? `วัคซีน${series ? ` ${series}` : ""}` : purpose.split(/\s*-\s*/)[0] + (series ? ` ${series}` : "");

/**
 * แผงสรุปการมาตามนัด (ขวาของตารางนัด · จอแคบอยู่เหนือตาราง)
 * นับเฉพาะวันที่ผ่านแล้ว วันนี้ "รอตัดสิน" เพราะระบบตัดสินมา/ขาดหลัง 21:00
 */
export function AttendancePanel({ reloadKey, onShowMissed, onOpen, onMoved }: {
  /** เปลี่ยนเมื่อรายการนัดโหลดใหม่ (ติ๊กโทรแล้ว ฯลฯ) */
  reloadKey: number;
  onShowMissed: () => void;
  onOpen: (id: string) => void;
  /** เลื่อนนัดสำเร็จ: แจ้งหน้ารายการให้โหลดใหม่ */
  onMoved: (id: string, message: string) => void;
}) {
  const [range, setRange] = useState<AttendanceRange>("30");
  const [data, setData] = useState<AttendanceSummary | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    fetch(`/api/appointments/attendance?range=${range}`, { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : Promise.reject((await r.json().catch(() => ({}))).error)))
      .then((j: AttendanceSummary) => { if (alive) { setData(j); setErr(""); } })
      .catch((e) => { if (alive) setErr(typeof e === "string" ? e : "โหลดสรุปไม่สำเร็จ"); });
    return () => { alive = false; };
  }, [range, reloadKey]);

  const peak = Math.max(1, ...(data?.days ?? []).map((d) => d.attended + d.noShow));
  const scale = BAR_MAX_PX / peak;
  const good = data?.rate != null && data.rate >= data.target;

  return (
    <aside className="card att-panel" aria-label="สรุปการมาตามนัด">
      <div className="att-head">
        <h2>สรุปการมาตามนัด</h2>
        <div className="segmented att-range" role="tablist" aria-label="ช่วงเวลา">
          {RANGES.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={range === k} className={range === k ? "on" : ""} onClick={() => setRange(k)}>{label}</button>
          ))}
        </div>
      </div>

      {err && <p className="err small">{err}</p>}
      {!data && !err && <p className="muted small">กำลังโหลด…</p>}
      {data && (
        <>
          <div className="att-rate-row">
            <span className={`att-rate ${data.rate == null ? "" : good ? "good" : "low"}`}>{data.rate == null ? "–" : `${data.rate}%`}</span>
            {data.delta != null && data.delta !== 0 && (
              <span className={`att-delta ${data.delta > 0 ? "up" : "down"}`}>{data.delta > 0 ? "▲" : "▼"} {Math.abs(data.delta)}% จาก {PREV_LABEL[data.range]}</span>
            )}
          </div>
          <div className="att-sub">มาตามนัด · เป้าคลินิก {data.target}%</div>
          <div className="att-meter" role="img" aria-label={`มาตามนัด ${data.rate ?? 0}% เป้า ${data.target}%`}>
            <div className="att-meter-fill" style={{ width: `${data.rate ?? 0}%` }} />
            <div className="att-meter-target" style={{ left: `${data.target}%` }} />
          </div>

          <div className="att-tiles">
            <div className="att-tile"><span>มาตามนัด</span><b className="good">{data.attended}</b></div>
            <div className="att-tile"><span>ขาดนัด</span><b className="bad">{data.noShow}</b>{data.cameOther > 0 && <small className="att-tile-sub">มาวันอื่น {data.cameOther}</small>}</div>
            <div className="att-tile"><span>ยกเลิก</span><b>{data.cancelled}</b></div>
          </div>

          <div className="att-label-row"><span>รายวัน 14 วันล่าสุด</span><span><i className="att-dot good" />มาตามนัด <i className="att-dot bad" />ขาด</span></div>
          <div className="att-chart">
            {data.days.map((d) => (
              <div key={d.date} className="att-col" title={d.pending ? "วันนี้ รอตัดสินหลัง 21:00" : `${thaiShortDate(d.date)} · ตรงนัด ${d.attended} · ขาด ${d.noShow}`}>
                {d.pending ? <div className="att-bar-pending" /> : (
                  <>
                    {d.noShow > 0 && <div className="att-bar bad" style={{ height: d.noShow * scale }} />}
                    {d.attended > 0 && <div className="att-bar good" style={{ height: d.attended * scale }} />}
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="att-days">
            {data.days.map((d) => <span key={d.date} className={d.pending ? "today" : undefined}>{d.pending ? "วันนี้" : weekday(d.date)}</span>)}
          </div>

          {data.missed.count > 0 && (
            <div className="att-missed">
              <div className="att-missed-head">
                <b>ขาดนัด ยังไม่ได้โทร · {data.missed.count} คน</b>
                <button type="button" className="link-btn" onClick={onShowMissed}>ดูทั้งหมด ›</button>
              </div>
              {data.missed.top.map((m) => (
                <div key={m.id} className="att-missed-row">
                  <button type="button" className="att-missed-who" onClick={() => onOpen(m.id)}>
                    <span className="one">{m.name}</span>
                    <span className="att-missed-meta one">
                      {m.hn ? `HN ${shortHn(m.hn)} · ` : ""}{shortPurpose(m.purpose, m.series)} · ขาด {dayMonth(m.date)}{m.repeat > 1 && <em> · ครั้งที่ {m.repeat}</em>}
                    </span>
                    {m.came && <span className="att-missed-came one" title={m.came.dx ?? undefined}>{m.came.date < m.date ? "มาก่อนนัด" : "มาคลินิก"} {dayMonth(m.came.date)}{m.came.dx ? ` · ${m.came.dx}` : ""}</span>}
                  </button>
                  <div className="att-missed-actions">
                    {m.phone ? <a className="btn ghost small" href={`tel:${m.phone.replace(/\D/g, "")}`}>โทร</a> : <span className="btn ghost small disabled" aria-disabled="true">โทร</span>}
                    <MissedReschedule id={m.id} name={m.name} today={bangkokToday()} onDone={onMoved} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {data.reasons.length > 0 && (
            <>
              <div className="att-label-row"><span>แยกตามเหตุผลนัด</span></div>
              {data.reasons.map((r) => (
                <div key={r.name} className="att-reason">
                  <div className="att-reason-row"><span className="one" title={r.name}>{r.name}</span><span><b className={r.rate >= data.target ? "good" : "warn"}>{r.rate}%</b> <span className="muted">· {r.total} นัด</span></span></div>
                  <div className="att-reason-track"><div className={r.rate >= data.target ? "good" : "warn"} style={{ width: `${r.rate}%` }} /></div>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </aside>
  );
}
