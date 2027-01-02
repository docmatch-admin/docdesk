"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import s from "./health.module.css";
import { Card, Icon, Level, LEVEL_COLOR, Seg } from "./ui";
import { bpLevel, levelLabel, sugarLevel, thShortDate, type Thresholds } from "@/lib/health-book-rules";
import { bkkDay } from "@/lib/date-format";
import { spaceOut, type ChartPoint, type VitalRange, type VitalSummary } from "@/lib/vitals-chart";

const DAY = 86400_000;
const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const clock = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(11, 16);
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export interface VitalChartData { kind: "bp" | "sugar"; thresholds: Thresholds; today: string; range: VitalRange; points: ChartPoint[]; summary: VitalSummary; doses: Record<string, { got: number; all: number }> }

/**
 * กราฟค่าสุขภาพ: ทุกครั้งที่วัด (90 วัน = เฉลี่ยรายสัปดาห์) · แตะที่กราฟเพื่อดูค่าที่ใกล้ที่สุด
 * ความดัน = 2 เส้น ตัวบนกับตัวล่าง เส้นประคือเกณฑ์ของแต่ละตัว จุดส้มคือครั้งที่เกิน · น้ำตาล = จุด ก่อนอาหารทึบ หลังอาหารวงกลวง
 */
export function VitalChart({ d, busy, onRange }: { d: VitalChartData; busy: boolean; onRange: (r: VitalRange) => void }) {
  const bp = d.kind === "bp", weekly = d.range === 90;
  const pts = d.points;
  const [pick, setPick] = useState<number>(pts.length - 1);
  useEffect(() => { setPick(pts.length - 1); }, [pts]);
  const svg = useRef<SVGSVGElement>(null);

  const W = 326, H = d.kind === "bp" ? 224 : 196, x0 = 32, x1 = W - 6, y0 = 10, y1 = H - 26;
  const days = weekly ? 91 : d.range;
  const start = Date.parse(`${plus(d.today, -(days - 1))}T00:00:00+07:00`);
  const barW = weekly ? 10 : d.range === 7 ? 9 : 4;
  const xs = useMemo(() => spaceOut(pts.map((p) => x0 + 6 + ((x1 - x0 - 12) * (Date.parse(p.at) - start)) / (days * DAY)), x0 + barW / 2, x1 - barW / 2, barW + 1.5), [pts, start, days, barW, x1]);

  const hs = d.thresholds.bpHome.highSys, hd = d.thresholds.bpHome.highDia, sg = d.thresholds.sugar;
  const vals = bp ? [...pts.flatMap((p) => [p.sys!, p.dia!]), hs, hd] : [...pts.map((p) => p.glucose!), sg.low, sg.beforeMax, sg.afterMax];
  const lo = Math.floor((Math.min(...vals) - 8) / 10) * 10, hi = Math.ceil((Math.max(...vals) + 8) / 10) * 10;
  const Y = (v: number) => y0 + ((y1 - y0) * (hi - v)) / (hi - lo);

  const levelOf = (p: ChartPoint) => (bp ? bpLevel(p.sys!, p.dia!, p.source === "clinic" ? "clinic" : "self", d.thresholds) : sugarLevel(p.glucose!, p.meal, d.thresholds));
  /** เกณฑ์ของค่านี้ (วัดที่คลินิกใช้เกณฑ์คลินิก) */
  const over = (p: ChartPoint) => { const t = p.source === "clinic" ? d.thresholds.bpClinic : d.thresholds.bpHome; return { sys: p.sys! >= t.highSys, dia: p.dia! >= t.highDia, t }; };

  const overN = bp ? pts.filter((p) => { const v = over(p); return v.sys || v.dia; }).length : 0;
  const ticks = weekly
    ? [0, 4, 8, 12].map((w) => plus(d.today, -(12 - w) * 7 - 3)).map((day) => ({ day, t: thShortDate(day).slice(0, 5) }))
    : d.range === 7 ? Array.from({ length: 7 }, (_, i) => plus(d.today, i - 6)).map((day) => ({ day, t: WD[new Date(`${day}T12:00:00Z`).getUTCDay()] }))
      : [0, 1, 2, 3, 4].map((i) => plus(d.today, -28 + i * 7)).map((day) => ({ day, t: thShortDate(day).slice(0, 5) }));
  const tx = (day: string) => x0 + 6 + ((x1 - x0 - 12) * (Date.parse(`${day}T12:00:00+07:00`) - start)) / (days * DAY);

  const onTap = (clientX: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !pts.length) return;
    const x = ((clientX - box.left) / box.width) * W;
    setPick(xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(xs[best] - x) ? i : best), 0));
  };

  const cur = pts[pick] as ChartPoint | undefined;
  const day = cur ? bkkDay(cur.at) : "";
  const dose = cur && !weekly ? d.doses[day] : undefined;
  const lv = cur ? levelOf(cur) : "ok";
  const o = cur && bp ? over(cur) : null;
  const why = !cur ? "" : bp ? (o!.sys && o!.dia ? "เกินเกณฑ์ทั้งตัวบนและตัวล่าง" : o!.sys ? "เกินเกณฑ์เฉพาะตัวบน" : o!.dia ? "เกินเกณฑ์เฉพาะตัวล่าง" : "") : "";
  const sum = d.summary;

  return (
    <Card>
      <Seg items={[{ v: "7", t: "7 วัน" }, { v: "30", t: "30 วัน" }, { v: "90", t: "90 วัน" }]} value={String(d.range) as "7" | "30" | "90"} onChange={(v) => onRange(Number(v) as VitalRange)} />
      {!pts.length ? <div className={`${s.sm} ${s.muted}`} style={{ padding: "20px 0 6px" }}>ยังไม่มีค่าในช่วงนี้</div> : (
        <div style={{ opacity: busy ? 0.5 : 1 }} aria-busy={busy}>
          <div className={s.vsum}>
            {bp ? <div><span>ค่าเฉลี่ย</span><b>{sum.sys}/{sum.dia}</b></div> : <>
              {sum.before != null ? <div><span>เฉลี่ยก่อนอาหาร</span><b>{sum.before}</b></div> : null}
              {sum.after != null ? <div><span>เฉลี่ยหลังอาหาร</span><b>{sum.after}</b></div> : null}
            </>}
            <span className={s.vcount}>{`วัด ${sum.n} ครั้ง`}{bp && !weekly ? <b style={{ display: "block", fontSize: 15, lineHeight: 1.4, letterSpacing: 0, textAlign: "right", color: overN ? "var(--hi)" : "var(--ok)", fontWeight: 600 }}>{overN ? `เกินเกณฑ์ ${overN} ครั้ง` : "ไม่เกินเกณฑ์เลย"}</b> : null}</span>
          </div>
          <svg ref={svg} viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={bp ? "กราฟความดัน" : "กราฟน้ำตาล"} style={{ display: "block", maxWidth: 448, cursor: "pointer", touchAction: "pan-y" }} onPointerDown={(e) => onTap(e.clientX)}>
            {!bp ? <rect x={x0} y={Y(sg.beforeMax)} width={x1 - x0} height={Y(sg.low) - Y(sg.beforeMax)} style={{ fill: "var(--band)" }} /> : null}
            {(bp ? [hs, hd] : [sg.afterMax, sg.beforeMax, sg.low]).map((v) => (
              <g key={v}>
                <line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} style={{ stroke: "var(--q)" }} strokeWidth={1} strokeDasharray="3 4" />
                <text x={x0 - 6} y={Y(v) + 4.5} textAnchor="end" fontSize={13} style={{ fill: "var(--m)" }}>{v}</text>
              </g>
            ))}
            {cur ? <line x1={xs[pick]} x2={xs[pick]} y1={y0 - 6} y2={y1 + 4} style={{ stroke: "var(--ib)" }} strokeWidth={barW + 8} strokeLinecap="round" opacity={0.45} /> : null}
            {bp ? (["sys", "dia"] as const).map((k) => {
              const color = k === "sys" ? "var(--bp)" : "var(--dia)", lim = d.thresholds.bpHome;
              return (
                <g key={k}>
                  <polyline points={pts.map((p, i) => `${xs[i].toFixed(1)},${Y(p[k]!).toFixed(1)}`).join(" ")} fill="none" style={{ stroke: color }} strokeWidth={d.range === 30 ? 2 : 2.5} strokeLinejoin="round" strokeLinecap="round" />
                  {pts.map((p, i) => {
                    const hot = over(p)[k], on = i === pick, very = p[k]! >= (k === "sys" ? lim.veryHighSys : lim.veryHighDia);
                    // 30 วัน: วาดเฉพาะจุดที่เกินเกณฑ์กับจุดที่เลือก เส้นจะได้ไม่รก
                    if (d.range === 30 && !hot && !on) return null;
                    return <circle key={p.id} cx={xs[i]} cy={Y(p[k]!)} r={on ? 6 : d.range === 30 ? 3.2 : 4.2} style={{ fill: very ? "var(--vh)" : hot ? "var(--hi)" : color, stroke: "var(--c)" }} strokeWidth={on ? 2.5 : 1} />;
                  })}
                </g>
              );
            }) : pts.map((p, i) => {
              const after = p.meal === "after", l = levelOf(p), col = l === "ok" ? (after ? "var(--med)" : "var(--sug)") : LEVEL_COLOR[l];
              return <circle key={p.id} cx={xs[i]} cy={Y(p.glucose!)} r={d.range === 30 ? 3.2 : 5} style={{ fill: after ? "var(--c)" : col, stroke: col }} strokeWidth={2.2} />;
            })}
            {ticks.map((t) => <text key={t.day} x={tx(t.day)} y={H - 5} textAnchor="middle" fontSize={13} style={{ fill: "var(--m)" }}>{t.t}</text>)}
          </svg>
          <div className={s.legend} style={{ flexWrap: "wrap", rowGap: 4, marginTop: 6 }}>
            {bp ? <>
              <span><i style={{ background: "var(--bp)" }} />ตัวบน</span>
              <span><i style={{ background: "var(--dia)" }} />ตัวล่าง</span>
              <span><i style={{ background: "var(--hi)" }} />เกินเกณฑ์</span>
            </> : <>
              <span><i style={{ background: "var(--sug)" }} />ก่อนอาหาร</span>
              <span><i style={{ background: "var(--c)", boxShadow: "inset 0 0 0 2.5px var(--med)" }} />หลังอาหาร</span>
            </>}
            {weekly ? <span>เฉลี่ยรายสัปดาห์</span> : null}
          </div>
          {cur ? (
            <div className={s.vpick} aria-live="polite">
              <button type="button" className={s.iconBtn} aria-label="ค่าก่อนหน้า" disabled={pick === 0} onClick={() => setPick(pick - 1)}><Icon n="back" size={22} /></button>
              <div>
                <div className={s.vpickTop}><b className={s.num}>{bp ? `${cur.sys}/${cur.dia}` : cur.glucose}</b><Level level={lv} label={levelLabel(d.kind, lv)} /></div>
                <div className={`${s.sm} ${s.muted}`}>{weekly ? `สัปดาห์ ${thShortDate(bkkDay(cur.at))}` : `${day === d.today ? "วันนี้" : thShortDate(day)} ${clock(cur.at)}`}{!bp ? ` ${cur.meal === "after" ? "หลังอาหาร" : "ก่อนอาหาร"}` : ""}</div>
                {why ? <div className={s.sm}>{why}</div> : null}
                <div className={`${s.sm} ${s.muted}`}>{weekly ? `วัด ${cur.n} ครั้ง` : cur.source === "clinic" ? "วัดที่คลินิก" : "วัดเอง"}</div>
                {dose ? <div className={s.sm}>{dose.got >= dose.all ? (day === d.today ? "วันนี้กินยาครบ" : "วันนั้นกินยาครบ") : `${day === d.today ? "วันนี้กินยาแล้ว" : "วันนั้นกินยา"} ${dose.got} จาก ${dose.all}`}</div> : null}
              </div>
              <button type="button" className={s.iconBtn} aria-label="ค่าถัดไป" disabled={pick >= pts.length - 1} onClick={() => setPick(pick + 1)}><Icon n="chev" size={22} /></button>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
