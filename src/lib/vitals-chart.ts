/**
 * กราฟค่าสุขภาพ: คำนวณอย่างเดียว ใช้ทั้ง server และหน้าเว็บ (เทสต์ scripts/vitals-chart.test.mjs)
 */
export type VitalRange = 7 | 30 | 90;
export const parseRange = (v: unknown): VitalRange => (Number(v) === 30 ? 30 : Number(v) === 90 ? 90 : 7);

export interface ChartPoint { id: string; at: string; sys: number | null; dia: number | null; glucose: number | null; meal: "before" | "after" | null; source: string; /** จำนวนครั้งที่รวม (ค่าเฉลี่ยรายสัปดาห์) */ n: number }

const DAY = 86400_000;
const avg = (v: (number | null)[]) => { const x = v.filter((n): n is number => n != null); return x.length ? Math.round(x.reduce((s, n) => s + n, 0) / x.length) : null; };

/** 90 วัน: เฉลี่ยทีละ 7 วันนับถอยจากวันนี้ · น้ำตาลแยกก่อน/หลังอาหาร · at = วันแรกของสัปดาห์ เที่ยงวัน */
export function weekly(rows: ChartPoint[], today: string): ChartPoint[] {
  const end = Date.parse(`${today}T00:00:00+07:00`) + DAY;
  const by = new Map<string, ChartPoint[]>();
  for (const r of rows) {
    const w = Math.floor((end - 1 - Date.parse(r.at)) / (7 * DAY));
    if (w < 0) continue;
    const k = `${w}|${r.glucose != null ? (r.meal === "after" ? "after" : "before") : ""}`;
    (by.get(k) ?? by.set(k, []).get(k)!).push(r);
  }
  return [...by].map(([k, v]) => {
    const [w, meal] = k.split("|");
    return { id: `w${k}`, at: new Date(end - (Number(w) + 1) * 7 * DAY + DAY / 2).toISOString(), sys: avg(v.map((x) => x.sys)), dia: avg(v.map((x) => x.dia)), glucose: avg(v.map((x) => x.glucose)), meal: (meal || null) as ChartPoint["meal"], source: "avg", n: v.length };
  }).sort((a, b) => a.at.localeCompare(b.at));
}

export interface VitalSummary { n: number; sys: number | null; dia: number | null; before: number | null; after: number | null }
export const summarize = (rows: ChartPoint[]): VitalSummary => ({
  n: rows.length, sys: avg(rows.map((r) => r.sys)), dia: avg(rows.map((r) => r.dia)),
  before: avg(rows.filter((r) => r.meal !== "after").map((r) => r.glucose)), after: avg(rows.filter((r) => r.meal === "after").map((r) => r.glucose)),
});

/** จัดตำแหน่งที่เรียงแล้วไม่ให้ชิดกว่า gap และไม่ล้น x0–x1 */
export function spaceOut(xs: number[], x0: number, x1: number, gap: number): number[] {
  const n = xs.length;
  if (n < 2) return xs.map((x) => Math.min(x1, Math.max(x0, x)));
  const g = Math.min(gap, (x1 - x0) / (n - 1));
  const x = [...xs];
  x[0] = Math.max(x0, x[0]);
  for (let i = 1; i < n; i++) x[i] = Math.max(x[i], x[i - 1] + g);
  x[n - 1] = Math.min(x[n - 1], x1);
  for (let i = n - 2; i >= 0; i--) x[i] = Math.min(x[i], x[i + 1] - g);
  return x;
}
/** แกนเวลาของกราฟผลแล็บ: ระยะห่างตามเวลาจริง แต่ตัวเลขไม่ทับกัน */
export function spreadX(times: number[], x0: number, x1: number, gap: number): number[] {
  if (times.length <= 1) return times.map(() => (x0 + x1) / 2);
  const span = times[times.length - 1] - times[0];
  return spaceOut(times.map((t) => (span > 0 ? x0 + ((x1 - x0) * (t - times[0])) / span : x0)), x0, x1, gap);
}
