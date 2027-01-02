"use client";

import { useEffect, useState, type ReactNode } from "react";
import s from "./health.module.css";
import { Btn, Icon } from "./ui";
import { mealText, slotLabel } from "@/lib/health-book-rules";
import { groupPeriods, pillShape, PERIODS, type Period, type PillShape } from "@/lib/home-looks-rules";

/** รูปแบบหน้าแรกที่เลือกได้ นอกจากแบบมาตรฐาน: แผงยา (pack) และ ตัวใหญ่ (big) */
export type HomeLayout = "classic" | "pack" | "big";
interface DoseItem { medId: string; name: string; dose: string | null; taken: boolean; takenAt: string | null }
export interface LookSlot { time: string; label: string; meal: "before" | "after" | null; items: DoseItem[]; state: "done" | "now" | "next"; doneAt: string | null }
export interface LookMeds { slots: LookSlot[]; taken: number; total: number; busy: string | null; dose: (medId: string, time: string, taken: boolean) => void; takeAll: (items: { medId: string; time: string }[]) => void; openMeds: () => void; addMed: () => void }

/** รูปตามชนิดยา สีกลาง ๆ ไม่ใช่สีของยาจริง */
function Pill({ k, size }: { k: PillShape; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
      {k === "tablet" ? <><ellipse cx="26" cy="29" rx="21" ry="14" style={{ fill: "var(--pillSh)" }} /><ellipse cx="26" cy="25" rx="21" ry="14" style={{ fill: "var(--pill)" }} /><path d="M26 13v24" style={{ stroke: "var(--pillSh)" }} strokeWidth="2" /></>
        : k === "capsule" ? <g transform="rotate(-35 26 26)"><rect x="4" y="15" width="44" height="22" rx="11" style={{ fill: "var(--well)" }} /><path d="M26 15h11a11 11 0 010 22H26z" style={{ fill: "var(--pill)" }} /></g>
          : k === "drop" ? <><path d="M26 5C34 16 40 23 40 31a14 14 0 01-28 0C12 23 18 16 26 5z" style={{ fill: "var(--happi)" }} /><path d="M19 31a7 7 0 006 7" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="3.5" strokeLinecap="round" /></>
            : <><rect x="18" y="5" width="16" height="9" rx="2.5" style={{ fill: "var(--happi)" }} /><path d="M19 14h14l4 7v21a4 4 0 01-4 4H19a4 4 0 01-4-4V21z" style={{ fill: "var(--pill)" }} /><rect x="15" y="25" width="22" height="12" style={{ fill: "var(--pillSh)" }} /></>}
    </svg>
  );
}

const nowPeriod = (slots: LookSlot[]): Period => { const n = slots.find((x) => x.state === "now") ?? slots.at(-1); return (n ? slotLabel(n.time).slice(2) : "เช้า") as Period; };
/** ช่วงที่เลือก: ตามมื้อปัจจุบัน จนกว่าจะแตะเอง */
function usePeriod(slots: LookSlot[]) {
  const now = nowPeriod(slots);
  const [sel, setSel] = useState<Period>(now);
  useEffect(() => { setSel(now); }, [now]);
  return [sel, setSel] as const;
}
const doseLine = (d: { dose: string | null; meal: LookSlot["meal"] }) => [d.dose, mealText(d.meal)].filter(Boolean).join(" ");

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
                      {x.taken ? <Icon n="check" size={size * 0.45} color="var(--lk)" w={3.2} /> : <Pill k={pillShape(x.name, x.dose)} size={size * 0.78} />}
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
                    <Pill k={pillShape(x.name, x.dose)} size={30} />
                    <span><b>{x.name}</b><small>{doseLine(x)}</small></span>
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

/** ตัวใหญ่: ทีละช่วง ชื่อยาเต็ม ช่องติ๊กใหญ่ */
export function BigMeds({ m }: { m: LookMeds }) {
  const by = groupPeriods(m.slots);
  const [sel, setSel] = usePeriod(m.slots);
  const list = by[sel], left = list.filter((x) => !x.taken);
  if (!m.total) return <section className={s.bigMeds}><h2>ยาวันนี้</h2><Empty m={m} /></section>;
  return (
    <section className={s.bigMeds}>
      <h2>{`ยา${sel}`}<br />{!list.length ? "ไม่มียา" : left.length ? `${left.length} รายการ` : "ครบแล้ว"}</h2>
      {list.map((x) => (
        <button key={x.medId + x.time} type="button" className={s.bigRow} aria-pressed={x.taken} disabled={m.busy === x.medId} onClick={() => m.dose(x.medId, x.time, !x.taken)}>
          <span><b>{x.name}</b><small>{doseLine(x)}</small></span>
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
    pack: <><rect x="6" y="8" width="60" height="48" rx="6" style={{ fill: "var(--c)" }} />{[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => <circle key={`${c}${r}`} cx={14.5 + c * 14.3} cy={18 + r * 14} r="5" style={{ fill: c === 1 ? "var(--a)" : "var(--ib)" }} />))}<rect x="6" y="61" width="28" height="13" rx="4" style={{ fill: "var(--c)" }} /><rect x="38" y="61" width="28" height="13" rx="4" style={{ fill: "var(--c)" }} /></>,
    big: <><rect width="72" height="42" style={{ fill: "var(--bBlock)" }} /><path d="M9 14h40M9 28h28" style={{ stroke: "var(--bInk)" }} strokeWidth="7" strokeLinecap="round" /><rect y="42" width="72" height="19" style={{ fill: "var(--bBp)" }} /><path d="M38 51.5h25" stroke="#fff" strokeWidth="7" strokeLinecap="round" /><rect y="61" width="72" height="19" style={{ fill: "var(--bSug)" }} /></>,
  };
  const items: [HomeLayout, string][] = [["classic", "มาตรฐาน"], ["pack", "แผงยา"], ["big", "ตัวใหญ่"]];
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
