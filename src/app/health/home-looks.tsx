"use client";

import { useEffect, useState, type ReactNode } from "react";
import s from "./health.module.css";
import { Btn, Icon } from "./ui";
import { mealText, slotLabel } from "@/lib/health-book-rules";
import { Pill } from "@/components/pill";
import { lookText, type DrugLook, type UnitKind } from "@/lib/drug-look-rules";
import { doseWords, groupPeriods, pillAmount, pillShape, PERIODS, type Period } from "@/lib/home-looks-rules";

/** รูปแบบหน้าแรกที่เลือกได้ นอกจากแบบมาตรฐาน: ท้องฟ้าวันนี้ (sky) แผงยา (pack) และ ตัวใหญ่ (big) */
export type HomeLayout = "classic" | "sky" | "pack" | "big";
interface DoseItem { medId: string; name: string; dose: string | null; taken: boolean; takenAt: string | null; look?: DrugLook | null; unit?: UnitKind | null }
export interface LookSlot { time: string; label: string; meal: "before" | "after" | null; items: DoseItem[]; state: "done" | "now" | "next"; doneAt: string | null }
export interface LookMeds { slots: LookSlot[]; taken: number; total: number; busy: string | null; dose: (medId: string, time: string, taken: boolean) => void; takeAll: (items: { medId: string; time: string }[]) => void; openMeds: () => void; addMed: () => void }

const nowPeriod = (slots: LookSlot[]): Period => { const n = slots.find((x) => x.state === "now") ?? slots.at(-1); return (n ? slotLabel(n.time).slice(2) : "เช้า") as Period; };
/** ช่วงที่เลือก: ตามมื้อปัจจุบัน จนกว่าจะแตะเอง */
function usePeriod(slots: LookSlot[]) {
  const now = nowPeriod(slots);
  const [sel, setSel] = useState<Period>(now);
  useEffect(() => { setSel(now); }, [now]);
  return [sel, setSel] as const;
}
const doseLine = (d: { dose: string | null; meal: LookSlot["meal"] }) => [doseWords(d.dose), mealText(d.meal)].filter(Boolean).join(" ");
/** หน้าตายาจริงที่คลินิกตั้งไว้: "เม็ดกลม สีเหลือง" */
const Face = ({ look }: { look?: DrugLook | null }) => (look ? <small className={s.face}>{lookText(look)}</small> : null);

function Empty({ m }: { m: LookMeds }) {
  return <><div className={`${s.sm} ${s.muted}`} style={{ margin: "6px 0 12px" }}>วันนี้ไม่มียาที่ต้องกิน</div><Btn sec onClick={m.addMed}><Icon n="plus" size={18} color="var(--lk)" w={2.4} />เพิ่มยาเอง</Btn></>;
}

/** แผงยา: 4 ช่วงของวัน แตะเม็ด = กินแล้ว แตะซ้ำ = ยกเลิก */
export function PackMeds({ m }: { m: LookMeds }) {
  const by = groupPeriods(m.slots);
  const [sel, setSel] = usePeriod(m.slots);
  const rows = Math.max(1, ...PERIODS.map((p) => by[p].length));
  const size = rows > 4 ? 46 : 60;
  const list = by[sel], left = list.filter((x) => !x.taken);
  return (
    <section className={s.pack} aria-label="แผงยาวันนี้">
      <button type="button" className={s.packHead} onClick={m.openMeds}><b>ยาวันนี้</b><span>กินแล้ว {m.taken} จาก {m.total}</span></button>
      {!m.total ? <div style={{ padding: "0 8px 6px" }}><Empty m={m} /></div> : (
        <>
          <div className={s.packGrid}>
            {PERIODS.map((p) => {
              const on = p === sel, times = [...new Set(by[p].map((x) => x.time))];
              return (
                <div key={p} className={`${s.packCol} ${on ? s.packOn : ""}`}>
                  <button type="button" aria-pressed={on} onClick={() => setSel(p)}><b>{p}</b><span className={s.num}>{times.length ? times[0] : "–"}</span></button>
                  {by[p].map((x) => (
                    <button key={x.medId + x.time} type="button" className={`${s.cell} ${x.taken ? s.cellDone : ""}`} style={{ width: size, height: size }} aria-pressed={x.taken} aria-label={`${x.name} ${x.time}`} disabled={m.busy === x.medId}
                      onClick={() => { setSel(p); m.dose(x.medId, x.time, !x.taken); }}>
                      {x.taken ? <Icon n="check" size={size * 0.45} color="var(--lk)" w={3.2} /> : <Pill kind={pillShape(x.name, x.dose, x.unit)} look={x.look} amount={pillAmount(x.dose)} size={size * 0.78} />}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
          {list.length ? (
            <>
              <div className={s.packList}>
                {list.map((x) => (
                  <div key={x.medId + x.time}>
                    <Pill kind={pillShape(x.name, x.dose, x.unit)} look={x.look} amount={pillAmount(x.dose)} size={30} />
                    <span><b>{x.name}</b><small>{doseLine(x)}</small><Face look={x.look} /></span>
                    {x.taken ? <em>กินแล้ว</em> : null}
                  </div>
                ))}
              </div>
              <Btn disabled={!left.length || !!m.busy} onClick={() => m.takeAll(left)}>{left.length ? (left.length === 1 ? "กินแล้ว" : `กินแล้วทั้ง ${left.length} รายการ`) : "กินครบแล้ว"}</Btn>
            </>
          ) : <div className={`${s.sm} ${s.muted}`} style={{ padding: "14px 8px 8px" }}>ช่วงนี้ไม่มียา</div>}
        </>
      )}
    </section>
  );
}

const SKY_CLASS: Record<Period, string> = { "เช้า": "skyDawn", "กลางวัน": "skyNoon", "เย็น": "skyDusk", "ก่อนนอน": "skyNight" };
/** ตำแหน่งดวงอาทิตย์ 4 ช่วงบนเส้นโค้ง (ซ้าย % · บน px) */
const ORBS: [number, number][] = [[13.85, 42], [37.95, 8], [62.05, 8], [86.15, 42]];
/** ท้องฟ้าวันนี้: สีฟ้าตามช่วงของวัน แตะดวงอาทิตย์เพื่อดูยาช่วงนั้น · head = หัวหน้า/คนในครอบครัว/วันที่ · showMeds = ปิดการ์ดยาไว้ก็ยังเห็นท้องฟ้า */
export function SkyMeds({ m, head, title, showMeds }: { m: LookMeds; head: ReactNode; title: ReactNode; showMeds: boolean }) {
  const by = groupPeriods(m.slots);
  const [sel, setSel] = usePeriod(m.slots);
  const list = by[sel], left = list.filter((x) => !x.taken);
  const faces = list.some((x) => x.look);
  const arc = showMeds && m.total > 0;
  return (
    <>
      <div className={`${s.sky} ${s[SKY_CLASS[sel]]}`}>
        {head}
        <div className={s.skyTop}>{title}<h1>{!showMeds ? "วันนี้" : !m.total ? "วันนี้ไม่มียา" : !list.length ? `ยา${sel} ไม่มียา` : left.length ? `ยา${sel} ${left.length} รายการ` : `ยา${sel} กินครบแล้ว`}</h1></div>
        <div className={s.skyArc} style={arc ? undefined : { height: showMeds ? 130 : 80 }}>
          <svg aria-hidden="true" viewBox={arc ? "0 200 390 248" : "0 318 390 130"} preserveAspectRatio="none">
            {arc ? <path d="M0 297 Q195 151 390 297" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="2" strokeDasharray="2 8" strokeLinecap="round" /> : null}
            <path d="M0 372 C70 330 150 342 210 366 C270 388 330 352 390 340 L390 448 L0 448 Z" style={{ fill: "var(--hillB)" }} />
            <path d="M0 400 C90 372 170 410 250 398 C310 390 350 376 390 384 L390 448 L0 448 Z" style={{ fill: "var(--hillF)" }} />
          </svg>
          {arc ? PERIODS.map((p, i) => {
            const l = by[p], on = p === sel, done = l.length > 0 && l.every((x) => x.taken);
            return (
              <button key={p} type="button" aria-pressed={on} aria-label={`ยา${p}`} onClick={() => setSel(p)} style={{ left: `${ORBS[i][0]}%`, top: ORBS[i][1] }}>
                <i className={`${on ? s.orbOn : ""} ${done ? s.orbDone : ""}`}>{done ? <Icon n="check" size={17} color="var(--orbTick)" w={3.6} /> : null}</i>
                <b>{p}</b><span className={s.num}>{l[0]?.time ?? "–"}</span>
              </button>
            );
          }) : null}
        </div>
      </div>
      {showMeds ? (
        <section className={s.skyCard} aria-label="ยาวันนี้">
          {!m.total ? <div style={{ paddingTop: 10 }}><Empty m={m} /></div> : !list.length ? <div className={`${s.sm} ${s.muted}`} style={{ padding: "16px 0 4px" }}>ช่วงนี้ไม่มียา</div> : (
            <>
              {list.map((x) => (
                <button key={x.medId + x.time} type="button" className={s.skyRow} aria-pressed={x.taken} disabled={m.busy === x.medId} onClick={() => m.dose(x.medId, x.time, !x.taken)}>
                  {faces ? <Pill kind={pillShape(x.name, x.dose, x.unit)} look={x.look} amount={pillAmount(x.dose)} size={38} /> : null}
                  <span><b>{x.name}</b><small>{doseLine(x)}</small><Face look={x.look} /></span>
                  <i className={x.taken ? s.skyTick : ""}>{x.taken ? <Icon n="check" size={18} color="#fff" w={3.6} /> : null}</i>
                </button>
              ))}
              <button type="button" className={s.skyBtn} disabled={!left.length || !!m.busy} onClick={() => m.takeAll(left)}>{left.length ? (left.length === 1 ? "กินแล้ว" : `กินแล้วทั้ง ${left.length} รายการ`) : "กินครบแล้ว"}</button>
            </>
          )}
        </section>
      ) : null}
    </>
  );
}

/** แถวความดัน/น้ำตาลของแบบท้องฟ้า: ตัวเลขใหญ่ + เส้น 7 วันบนแถบช่วงปกติ (มีอย่างน้อย 2 ครั้ง) */
export function SkyVital({ title, value, status, line, kind, onClick }: { title: ReactNode; value: ReactNode; status: ReactNode; line?: { values: number[]; band: [number, number] } | null; kind: "bp" | "sugar"; onClick: () => void }) {
  const v = line?.values ?? [], w = 118, h = 52, color = kind === "bp" ? "var(--skyL1)" : "var(--skyL2)";
  // แกนตามค่าที่วัด แถบช่วงปกติที่เลยออกไปตัดที่ขอบ เส้นจึงไม่แบน
  const gap = Math.max(12, (Math.max(...v, 0) - Math.min(...v, 999)) * 0.3), lo = Math.min(...v, 999) - gap, hi = Math.max(...v, 0) + gap * 0.5;
  const y = (n: number) => 4 + ((hi - Math.min(hi, Math.max(lo, n))) / (hi - lo || 1)) * (h - 8);
  const pts = v.map((n, i) => [6 + (i * (w - 12)) / Math.max(1, v.length - 1), y(n)] as const);
  return (
    <button type="button" onClick={onClick}>
      <span><small>{title}</small><b>{value}</b>{status}</span>
      {line && v.length > 1 ? (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
          <rect x="0" y={y(line.band[1])} width={w} height={Math.max(4, y(line.band[0]) - y(line.band[1]))} rx="6" style={{ fill: "var(--al)" }} />
          <polyline points={pts.map((q) => q.map((n) => n.toFixed(1)).join(",")).join(" ")} fill="none" style={{ stroke: color }} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="5" style={{ fill: color }} />
        </svg>
      ) : null}
    </button>
  );
}

/** ตัวใหญ่: ทีละช่วง ชื่อยาเต็ม ช่องติ๊กใหญ่ */
export function BigMeds({ m }: { m: LookMeds }) {
  const by = groupPeriods(m.slots);
  const [sel, setSel] = usePeriod(m.slots);
  const list = by[sel], left = list.filter((x) => !x.taken);
  // มียาที่ตั้งรูปไว้ = แสดงรูปทุกแถว ชื่อยาจึงตรงแนวเดียวกัน
  const faces = list.some((x) => x.look);
  if (!m.total) return <section className={s.bigMeds}><h2>ยาวันนี้</h2><Empty m={m} /></section>;
  return (
    <section className={s.bigMeds}>
      <h2>{`ยา${sel}`}<br />{!list.length ? "ไม่มียา" : left.length ? `${left.length} รายการ` : "ครบแล้ว"}</h2>
      {list.map((x) => (
        <button key={x.medId + x.time} type="button" className={s.bigRow} aria-pressed={x.taken} disabled={m.busy === x.medId} onClick={() => m.dose(x.medId, x.time, !x.taken)}>
          {faces ? <Pill kind={pillShape(x.name, x.dose, x.unit)} look={x.look} amount={pillAmount(x.dose)} size={44} /> : null}
          <span><b>{x.name}</b><small>{doseLine(x)}</small><Face look={x.look} /></span>
          <i className={x.taken ? s.bigTick : ""}>{x.taken ? <Icon n="check" size={26} color="var(--bBg)" w={3.6} /> : null}</i>
        </button>
      ))}
      {list.length ? <button type="button" className={s.bigBtn} disabled={!left.length || !!m.busy} onClick={() => m.takeAll(left)}>{left.length ? "กินแล้วทั้งหมด" : "กินครบแล้ว"}</button> : null}
      <div className={s.bigTabs}>
        {PERIODS.map((p) => {
          const l = by[p];
          return <button key={p} type="button" aria-pressed={p === sel} className={p === sel ? s.bigTabOn : ""} onClick={() => setSel(p)}><b>{p}</b><span>{!l.length ? "ไม่มียา" : l.every((x) => x.taken) ? "ครบแล้ว" : l[0].time}</span></button>;
        })}
      </div>
    </section>
  );
}

/** แถวเต็มความกว้างของแบบตัวใหญ่ */
export function BigRow({ title, sub, value, tone, onClick }: { title: ReactNode; sub: ReactNode; value: ReactNode; tone?: "bp" | "sugar" | "appt"; onClick: () => void }) {
  return <button type="button" className={`${s.bigStat} ${tone === "bp" ? s.bigBp : tone === "sugar" ? s.bigSug : tone === "appt" ? s.bigAppt : ""}`} onClick={onClick}><span><b>{title}</b><small>{sub}</small></span><strong>{value}</strong></button>;
}

/** เลือกรูปแบบหน้าแรก: ภาพย่อ + ชื่อ */
export function LookPicker({ value, onChange }: { value: HomeLayout; onChange: (v: HomeLayout) => void }) {
  const art: Record<HomeLayout, ReactNode> = {
    classic: <><rect x="6" y="8" width="60" height="38" rx="5" style={{ fill: "var(--c)" }} /><path d="M14 18h30M14 27h38M14 36h26" style={{ stroke: "var(--ib)" }} strokeWidth="4" strokeLinecap="round" /><rect x="6" y="51" width="28" height="22" rx="5" style={{ fill: "var(--c)" }} /><rect x="38" y="51" width="28" height="22" rx="5" style={{ fill: "var(--c)" }} /></>,
    sky: <><rect width="72" height="40" style={{ fill: "var(--skyArt)" }} /><path d="M6 27Q36 5 66 27" fill="none" style={{ stroke: "var(--n)" }} strokeOpacity=".4" strokeWidth="1.5" strokeDasharray="1 4" strokeLinecap="round" /><circle cx="27" cy="17" r="6.5" style={{ fill: "var(--skyOrb)" }} /><path d="M0 34c14-7 28-3 40 1 12 3 22-2 32-5v12H0z" style={{ fill: "var(--skyHill)" }} /><rect x="6" y="36" width="60" height="22" rx="6" style={{ fill: "var(--c)" }} /><rect x="6" y="62" width="28" height="13" rx="4" style={{ fill: "var(--c)" }} /><rect x="38" y="62" width="28" height="13" rx="4" style={{ fill: "var(--c)" }} /></>,
    pack: <><rect x="6" y="8" width="60" height="48" rx="6" style={{ fill: "var(--c)" }} />{[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => <circle key={`${c}${r}`} cx={14.5 + c * 14.3} cy={18 + r * 14} r="5" style={{ fill: c === 1 ? "var(--a)" : "var(--ib)" }} />))}<rect x="6" y="61" width="28" height="13" rx="4" style={{ fill: "var(--c)" }} /><rect x="38" y="61" width="28" height="13" rx="4" style={{ fill: "var(--c)" }} /></>,
    big: <><rect width="72" height="42" style={{ fill: "var(--bBlock)" }} /><path d="M9 14h40M9 28h28" style={{ stroke: "var(--bInk)" }} strokeWidth="7" strokeLinecap="round" /><rect y="42" width="72" height="19" style={{ fill: "var(--bBp)" }} /><path d="M38 51.5h25" stroke="#fff" strokeWidth="7" strokeLinecap="round" /><rect y="61" width="72" height="19" style={{ fill: "var(--bSug)" }} /></>,
  };
  const items: [HomeLayout, string][] = [["classic", "มาตรฐาน"], ["sky", "ท้องฟ้าวันนี้"], ["pack", "แผงยา"], ["big", "ตัวใหญ่"]];
  return (
    <div className={s.looks} role="group" aria-label="รูปแบบหน้าแรก">
      {items.map(([k, t]) => (
        <button key={k} type="button" aria-pressed={value === k} className={value === k ? s.lookOn : ""} onClick={() => onChange(k)}>
          <svg viewBox="0 0 72 80" width="100%" aria-hidden="true">{art[k]}</svg><span>{t}</span>
        </button>
      ))}
    </div>
  );
}
