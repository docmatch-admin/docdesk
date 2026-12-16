"use client";

import { useEffect, useState } from "react";
import type { AttendanceRange, AttendanceSummary } from "@/lib/attendance-rules";
import { thaiShortDate } from "@/lib/appointment-rules";
import { shortHn } from "./new-appointment";

const RANGES: [AttendanceRange, string][] = [["7", "7 วัน"], ["30", "30 วัน"], ["month", "เดือนนี้"]];
const PREV_LABEL: Record<AttendanceRange, string> = { "7": "7 วันก่อน", "30": "30 วันก่อน", month: "เดือนก่อน" };
const WEEKDAY = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const weekday = (d: string) => WEEKDAY[new Date(`${d}T12:00:00Z`).getUTCDay()];
const BAR_MAX_PX = 64;
const MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** "15 ธ.ค." (ตามแบบ: ไม่มีวันในสัปดาห์และปี) */
const dayMonth = (d: string) => `${Number(d.slice(8, 10))} ${MONTH[Number(d.slice(5, 7)) - 1]}`;
/** ชื่อเหตุผลนัดแบบสั้นให้อยู่บรรทัดเดียว: "โรคเรื้อรัง-รับยาต่อเนื่อง" → "โรคเรื้อรัง" · วัคซีน → "วัคซีน เข็ม 4/5" */
const shortPurpose = (purpose: string, series: string | null) =>
  /วัคซีน/.test(purpose) ? `วัคซีน${series ? ` ${series}` : ""}` : purpose.split(/\s*-\s*/)[0] + (series ? ` ${series}` : "");

/**
 * แผงสรุปการมาตามนัด (ขวาของตารางนัด · จอแคบอยู่เหนือตาราง)
 * นับเฉพาะวันที่ผ่านแล้ว วันนี้ "รอตัดสิน" เพราะระบบตัดสินมา/ขาดหลัง 21:00
 */
export function AttendancePanel({ reloadKey, onShowMissed, onOpen }: {
  /** เปลี่ยนเมื่อรายการนัดโหลดใหม่ (ติ๊กโทรแล้ว ฯลฯ) */
  reloadKey: number;
  onShowMissed: () => void;
  onOpen: (id: string) => void;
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

  const peak = Math.max(1, ...(data?.days ?? []).map((d) => d.attended + d.wrongDate + d.noShow));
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
          <div className="att-sub">มาตามนัด (รวมมาผิดนัด) · เป้าคลินิก {data.target}%</div>
          <div className="att-meter" role="img" aria-label={`มาตามนัด ${data.rate ?? 0}% เป้า ${data.target}%`}>
            <div className="att-meter-fill" style={{ width: `${data.rate ?? 0}%` }} />
            <div className="att-meter-target" style={{ left: `${data.target}%` }} />
          </div>

          <div className="att-tiles">
            <div className="att-tile"><span>มาตรงนัด</span><b className="good">{data.attended}</b></div>
            <div className="att-tile"><span>มาผิดนัด</span><b className="wrong">{data.wrongDate}</b></div>
            <div className="att-tile"><span>ขาดนัด</span><b className="bad">{data.noShow}</b></div>
            <div className="att-tile"><span>ยกเลิก</span><b>{data.cancelled}</b></div>
          </div>

          <div className="att-label-row"><span>รายวัน 14 วันล่าสุด</span><span><i className="att-dot good" />ตรงนัด <i className="att-dot wrong" />ผิดนัด <i className="att-dot bad" />ขาด</span></div>
          <div className="att-chart">
            {data.days.map((d) => (
              <div key={d.date} className="att-col" title={d.pending ? "วันนี้ รอตัดสินหลัง 21:00" : `${thaiShortDate(d.date)} · ตรงนัด ${d.attended} · ผิดนัด ${d.wrongDate} · ขาด ${d.noShow}`}>
                {d.pending ? <div className="att-bar-pending" /> : (
                  <>
                    {d.noShow > 0 && <div className="att-bar bad" style={{ height: d.noShow * scale }} />}
                    {d.wrongDate > 0 && <div className="att-bar wrong" style={{ height: d.wrongDate * scale }} />}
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
                  </button>
                  {m.phone ? <a className="btn ghost small" href={`tel:${m.phone.replace(/\D/g, "")}`}>โทร</a> : <span className="btn ghost small disabled" aria-disabled="true">โทร</span>}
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
