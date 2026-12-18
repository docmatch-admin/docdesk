// สรุปการมาตามนัด (แผงขวาหน้านัดหมาย) — ฟังก์ชันล้วน ไม่แตะฐานข้อมูล
// นับเฉพาะวันที่ผ่านแล้ว: ระบบตัดสินมา/ขาดหลัง 21:00 (mark-attendance) วันนี้จึงยัง "รอตัดสิน"
// อัตรามาตามนัด = มาตามนัด ÷ (มาตามนัด + ขาดนัด)
import { addDays } from "./appointment-rules";

export type AttendanceRange = "7" | "30" | "month";
export const ATTENDANCE_RANGES: AttendanceRange[] = ["7", "30", "month"];
export const parseAttendanceRange = (v: unknown): AttendanceRange =>
  (ATTENDANCE_RANGES as string[]).includes(String(v)) ? (v as AttendanceRange) : "30";

/** แถวนัดที่ต้องใช้ (คอลัมน์น้อยที่สุด) */
export interface AttendanceRow {
  id: string;
  hn: string | null;
  patient_name: string;
  phone: string | null;
  appoint_date: string;
  status: string;
  purpose_id: string | null;
  purpose_text: string | null;
  called_at: string | null;
  series_id: string | null;
  series_label: string | null;
  created_at?: string | null;
}

export const CHART_DAYS = 14;
/** ขาดนัดที่ยังไม่ได้โทร: นับย้อนหลังไม่เกินนี้ (เก่ากว่านี้ไม่ตามแล้ว) */
export const MISSED_LOOKBACK_DAYS = 30;

const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const prevMonthStart = (d: string) => monthStart(addDays(monthStart(d), -1));

/** ช่วงที่นับ (ถึงเมื่อวาน) + ช่วงก่อนหน้าไว้เทียบ + วันแรกที่ต้องดึงข้อมูล */
export function attendanceWindow(range: AttendanceRange, today: string) {
  const to = addDays(today, -1);
  let from: string, prevFrom: string, prevTo: string;
  if (range === "month") {
    from = monthStart(today);
    prevFrom = prevMonthStart(today);
    prevTo = addDays(from, -1);
  } else {
    const n = Number(range);
    from = addDays(today, -n);
    prevTo = addDays(from, -1);
    prevFrom = addDays(from, -n);
  }
  const fetchFrom = [prevFrom, addDays(today, -(CHART_DAYS - 1)), addDays(today, -MISSED_LOOKBACK_DAYS)].sort()[0];
  return { from, to, prevFrom, prevTo, fetchFrom };
}

const rateOf = (came: number, noShow: number) => (came + noShow ? Math.round((came / (came + noShow)) * 100) : null);
const CAME = new Set(["attended"]);
const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

export interface AttendanceSummary {
  range: AttendanceRange;
  target: number;
  rate: number | null;
  /** เทียบกับช่วงก่อนหน้า (จุดเปอร์เซ็นต์) · null = ช่วงก่อนไม่มีข้อมูล */
  delta: number | null;
  attended: number;
  noShow: number;
  cancelled: number;
  days: { date: string; attended: number; noShow: number; pending: boolean }[];
  reasons: { name: string; rate: number; total: number }[];
  /** ขาดนัดแต่มาคลินิกวันอื่นแล้ว (นับเป็นขาดนัดในอัตรา) */
  cameOther: number;
  missed: {
    count: number;
    top: { id: string; name: string; hn: string | null; phone: string | null; purpose: string; date: string; repeat: number; series: string | null; came: { date: string; dx: string | null } | null }[];
  };
}

export function summarizeAttendance(rows: AttendanceRow[], opts: { range: AttendanceRange; today: string; target: number; purposeNames: Map<string, string>; came?: Map<string, { date: string; dx: string | null }> }): AttendanceSummary {
  const { range, today, target, purposeNames } = opts;
  const came = opts.came ?? new Map<string, { date: string; dx: string | null }>();
  const w = attendanceWindow(range, today);
  const purposeOf = (r: AttendanceRow) => (r.purpose_id && purposeNames.get(r.purpose_id)) || r.purpose_text?.trim() || "อื่น ๆ";

  let attended = 0, noShow = 0, cancelled = 0, pa = 0, pn = 0;
  const byReason = new Map<string, { a: number; n: number }>();
  for (const r of rows) {
    if (inRange(r.appoint_date, w.from, w.to)) {
      if (r.status === "attended") attended++;
      else if (r.status === "no_show") noShow++;
      else if (r.status === "cancelled") cancelled++;
      if (CAME.has(r.status) || r.status === "no_show") {
        const k = purposeOf(r);
        const g = byReason.get(k) ?? { a: 0, n: 0 };
        if (CAME.has(r.status)) g.a++; else g.n++;
        byReason.set(k, g);
      }
    } else if (inRange(r.appoint_date, w.prevFrom, w.prevTo)) {
      if (CAME.has(r.status)) pa++;
      else if (r.status === "no_show") pn++;
    }
  }
  const rate = rateOf(attended, noShow);
  const prevRate = rateOf(pa, pn);

  const days = Array.from({ length: CHART_DAYS }, (_, i) => {
    const date = addDays(today, i - (CHART_DAYS - 1));
    const on = rows.filter((r) => r.appoint_date === date);
    return {
      date,
      attended: on.filter((r) => r.status === "attended").length,
      noShow: on.filter((r) => r.status === "no_show").length,
      pending: date >= today,
    };
  });

  const reasons = [...byReason.entries()]
    .map(([name, g]) => ({ name, total: g.a + g.n, rate: rateOf(g.a, g.n) ?? 0 }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "th"))
    .slice(0, 3);

  // ขาดนัดซ้ำ: นับจากข้อมูลที่ดึงมา (ย้อนหลังสูงสุด ~2 เดือน)
  const noShowsByHn = new Map<string, number>();
  for (const r of rows) if (r.status === "no_show" && r.hn) noShowsByHn.set(r.hn, (noShowsByHn.get(r.hn) ?? 0) + 1);
  const missedFrom = addDays(today, -MISSED_LOOKBACK_DAYS);
  // นับเป็นคน: คนเดียวขาดหลายนัด แสดงแถวเดียว (นัดที่ขาดล่าสุด)
  const latestByPerson = new Map<string, AttendanceRow>();
  for (const r of rows) {
    if (r.status !== "no_show" || r.called_at || r.appoint_date < missedFrom || r.appoint_date >= today) continue;
    const key = r.hn?.trim() || `${r.patient_name.trim()}|${r.phone ?? ""}`;
    const prev = latestByPerson.get(key);
    if (!prev || r.appoint_date > prev.appoint_date) latestByPerson.set(key, r);
  }
  const missedRows = [...latestByPerson.values()]
    .map((r) => ({
      id: r.id, name: r.patient_name, hn: r.hn, phone: r.phone, purpose: purposeOf(r), date: r.appoint_date,
      repeat: r.hn ? noShowsByHn.get(r.hn) ?? 1 : 1, series: r.series_id ? r.series_label : null,
      came: came.get(r.id) ?? null,
    }))
    // โทรก่อน: ขาดซ้ำ → วัคซีนเป็นชุด (เลยกำหนดเข็ม) → ขาดล่าสุด
    // มาคลินิกวันอื่นแล้วไว้ท้ายสุด (อาจมาคนละเรื่อง ดูก่อนโทร)
    .sort((a, b) => Number(!!a.came) - Number(!!b.came) || (b.repeat > 1 ? 1 : 0) - (a.repeat > 1 ? 1 : 0) || (b.series ? 1 : 0) - (a.series ? 1 : 0) || b.date.localeCompare(a.date));

  return {
    range, target, rate,
    delta: rate != null && prevRate != null ? rate - prevRate : null,
    attended, noShow, cancelled, days, reasons,
    missed: { count: missedRows.length, top: missedRows.slice(0, 3) },
    // ขาดนัดในช่วงที่เลือกแต่มาคลินิกวันอื่นแล้ว (ยังนับเป็นขาดนัดในอัตรา)
    cameOther: rows.filter((r) => r.status === "no_show" && inRange(r.appoint_date, w.from, w.to) && came.has(r.id)).length,
  };
}

// ---------------------------------------------------------------------------
// ขาดนัดแต่มาคลินิกวันอื่น (ไม่เปลี่ยนสถานะนัด ใช้บอกพนักงานไม่ต้องโทรตาม)
// ---------------------------------------------------------------------------
export const CAME_WINDOW_DAYS = 7;
const dayNum = (d: string) => Date.parse(`${d}T12:00:00Z`) / 86_400_000;
/**
 * วันที่คนไข้มาคลินิกใกล้วันนัดที่สุด (ภายใน ±7 วัน ไม่ใช่วันนัด) · ไม่นับ visit ตอนทำนัด (วันที่ลงนัดหรือก่อนนั้น)
 * และ visit ที่เป็นของนัดอื่นที่มาตามนัดแล้ว (เช่น วัคซีนเข็ม 3 มาวันที่ 10 ไม่ใช่เข็ม 4 มาแล้ว) · เท่ากันเลือกวันหลัง
 */
export function cameNear(appointDate: string, visitDates: Iterable<string>, createdDate: string, usedDates: Iterable<string> = []): string | null {
  const used = new Set(usedDates);
  const t = dayNum(appointDate);
  const near = [...new Set(visitDates)]
    .filter((d) => d !== appointDate && d > createdDate && !used.has(d) && Math.abs(dayNum(d) - t) <= CAME_WINDOW_DAYS)
    .sort((a, b) => Math.abs(dayNum(a) - t) - Math.abs(dayNum(b) - t) || b.localeCompare(a));
  return near[0] ?? null;
}
