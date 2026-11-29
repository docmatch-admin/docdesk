"use client";

import { isClosedDate, type ClinicSchedule } from "@/lib/appointment-rules";

export type DayCounts = Record<string, { total: number; slots: Record<string, number> }>;

const MONTH_TH = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const WEEK = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

const shift = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  return d.toISOString().slice(0, 7);
};

/**
 * ปฏิทินเลือกวัน แสดงจำนวนนัดต่อวัน วันปิดเป็นสีส้ม
 * plain: ไม่แสดงจำนวนนัด/วันปิด (เช่น เลือกวันที่ฉีดเข็ม 1 ย้อนหลัง)
 */
export function MonthCalendar({ month, onMonth, selected, min, max, counts = {}, schedule, onPick, plain = false, label = "ปฏิทินเลือกวันนัด" }: {
  month: string;
  onMonth: (m: string) => void;
  selected: string;
  min?: string;
  max?: string;
  counts?: DayCounts;
  schedule?: ClinicSchedule;
  onPick: (date: string) => void;
  plain?: boolean;
  label?: string;
}) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1, 12));
  const days = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: first.getUTCDay() }, () => null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];
  const canPrev = !min || shift(month, -1) >= min.slice(0, 7);
  const canNext = !max || shift(month, 1) <= max.slice(0, 7);

  return (
    <div className="appt-cal" role="group" aria-label={label}>
      <div className="appt-cal-head">
        <button type="button" className="btn ghost small" disabled={!canPrev} onClick={() => onMonth(shift(month, -1))} aria-label="เดือนก่อน">‹</button>
        <b>{MONTH_TH[m - 1]} {y + 543}</b>
        <button type="button" className="btn ghost small" disabled={!canNext} onClick={() => onMonth(shift(month, 1))} aria-label="เดือนถัดไป">›</button>
      </div>
      <div className="appt-cal-grid">
        {WEEK.map((w) => <div key={w} className="appt-cal-w">{w}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />;
          const out = (!!min && d < min) || (!!max && d > max);
          const closed = !plain && !!schedule && isClosedDate(d, schedule);
          const n = plain ? 0 : counts[d]?.total ?? 0;
          return (
            <button type="button" key={d} disabled={out} onClick={() => onPick(d)}
              className={`appt-cal-day ${d === selected ? "on" : ""} ${closed ? "closed" : ""}`}
              aria-label={`${Number(d.slice(8))} ${MONTH_TH[m - 1]}${closed ? " คลินิกปิด" : ""}${plain ? "" : ` นัดแล้ว ${n} ราย`}`}>
              <span>{Number(d.slice(8))}</span>
              {n > 0 && <span className="appt-cal-n">{n}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
