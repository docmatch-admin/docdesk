"use client";

import type { ReactNode } from "react";
import s from "./health.module.css";
import { splitLevelLabel } from "@/lib/health-book-rules";

/** ไอคอนเส้น 24px ชุดเดียวกับแบบ */
const ICON: Record<string, ReactNode> = {
  pill: <><path d="M10.5 20.5l10-10a4.95 4.95 0 10-7-7l-10 10a4.95 4.95 0 107 7z" /><path d="M8.5 8.5l7 7" /></>,
  heart: <><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0016.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 002 8.5c0 2.3 1.5 4 3 5.5l7 7z" /><path d="M3.2 12h6.3l.5-1 2 4.5 2-7 1.5 3.5h5.3" /></>,
  drop: <path d="M12 3c3.5 4.2 6 7.6 6 10.6A6 6 0 016 13.6C6 10.6 8.5 7.2 12 3z" />,
  syringe: <><path d="M18 2l4 4" /><path d="M17 7l3-3" /><path d="M19 9L8.7 19.3c-1 1-2.5 1-3.4 0l-.6-.6c-1-1-1-2.5 0-3.4L15 5" /><path d="M9 11l4 4" /><path d="M5 19l-3 3" /><path d="M14 4l6 6" /></>,
  home: <><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>,
  check: <path d="M5 12l5 5 9-10" />,
  plus: <path d="M12 5v14M5 12h14" />,
  chev: <path d="M9 6l6 6-6 6" />,
  back: <path d="M15 6l-6 6 6 6" />,
  flask: <><path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 001.3 2h12.4a1.5 1.5 0 001.3-2L14 9V3" /><path d="M7 15h10" /></>,
  bell: <><path d="M6 16V11a6 6 0 0112 0v5l2 2H4z" /><path d="M10 21h4" /></>,
  cal: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  steth: <><path d="M6 3v6a5 5 0 0010 0V3" /><path d="M11 14v2a5 5 0 0010 0v-1" /><circle cx="21" cy="13" r="2" /></>,
  sliders: <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
  gift: <><rect x="3" y="8" width="18" height="13" rx="2" /><path d="M3 12h18M12 8v13" /><path d="M12 8c-1.5-3-5-4-6-2s2 2 6 2zM12 8c1.5-3 5-4 6-2s-2 2-6 2z" /></>,
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  grip: <><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>,
};
export type IconName = keyof typeof ICON;

export function Icon({ n, size = 20, color = "currentColor", w = 2 }: { n: string; size?: number; color?: string; w?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ stroke: color }} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON[n]}
    </svg>
  );
}

/** สีประจำเรื่อง */
export const TONE = {
  med: ["var(--med)", "var(--medT)"], bp: ["var(--bp)", "var(--bpT)"], sugar: ["var(--sug)", "var(--sugT)"],
  vac: ["var(--vac)", "var(--vacT)"], lab: ["var(--lab)", "var(--labT)"], clinic: ["var(--lk)", "var(--al)"], pts: ["var(--pts)", "var(--ptsT)"],
} as const;
export type Tone = keyof typeof TONE;

export function Tile({ n, tone, size = 36, icon = 20, bg }: { n: string; tone: Tone; size?: number; icon?: number; bg?: string }) {
  return (
    <span className={s.tile} style={{ width: size, height: size, borderRadius: Math.round(size * 0.3), background: bg ?? TONE[tone][1] }}>
      <Icon n={n} size={icon} color={TONE[tone][0]} />
    </span>
  );
}

export function CHead({ n, tone, title, right, onClick }: { n: string; tone: Tone; title: ReactNode; right?: ReactNode; onClick?: () => void }) {
  const inner = <><Tile n={n} tone={tone} size={32} icon={18} /><b>{title}</b>{right}</>;
  return onClick
    ? <button type="button" className={s.chead} onClick={onClick} style={{ width: "100%", border: 0, background: "none", padding: 0, cursor: "pointer", textAlign: "left", fontSize: 17 }}>{inner}</button>
    : <div className={s.chead}>{inner}</div>;
}

export function Card({ children, flat, first, mt8, style }: { children: ReactNode; flat?: boolean; first?: boolean; mt8?: boolean; style?: React.CSSProperties }) {
  return <section className={[s.card, flat && s.cardFlat, first && s.first, mt8 && s.mt8].filter(Boolean).join(" ")} style={style}>{children}</section>;
}

/** สีตัวเลข/จุดในกราฟตามระดับ (สูงมาก แดง · สูง/ผิดปกติ ส้ม · ปกติ เขียว · ต่ำ ฟ้า) */
export const LEVEL_COLOR = { ok: "var(--ok)", high: "var(--hi)", abn: "var(--hi)", veryHigh: "var(--vh)", low: "var(--lo)" } as const;
export type AnyLevel = keyof typeof LEVEL_COLOR;
const LV_TONE = { ok: "ok", high: "hi", abn: "hi", veryHigh: "vhi", low: "lo" } as const;
const ARROW = { ok: "", high: "↑ ", abn: "", veryHigh: "↑↑ ", low: "↓ " } as const;
export const LEVEL_TEXT = { ok: "ปกติ", high: "สูง", abn: "ผิดปกติ", veryHigh: "สูงมาก", low: "ต่ำ" } as const;
/** ป้ายระดับ 4 ระดับ ใช้ทุกที่ในสมุด · สูงมากพื้นทึบให้สะดุดตา */
export function Level({ level, label, time }: { level: AnyLevel; label?: string; time?: string | null }) {
  const [chip, advice] = splitLevelLabel(label ?? LEVEL_TEXT[level]);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", rowGap: 4 }}>
      <span className={`${s.lv} ${s[LV_TONE[level]]}`}>{ARROW[level]}{chip}</span>
      {advice ? <b className={s.lvTime} style={{ color: LEVEL_COLOR[level], fontSize: 14 }}>{advice}</b> : null}
      {time ? <span className={`${s.muted} ${s.lvTime}`}>{time}</span> : null}
    </span>
  );
}
export function Status({ label, color, time }: { label: string; color: string; time?: string | null }) {
  return (
    <span className={s.status}>
      <i style={{ background: color }} />
      <b style={{ color }}>{label}</b>
      {time ? <span className={s.muted}>{time}</span> : null}
    </span>
  );
}

export function Top({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <header className={s.top}>
      {onBack ? <button type="button" aria-label="ย้อนกลับ" className={`${s.iconBtn} ${s.back}`} onClick={onBack}><Icon n="back" size={24} /></button> : null}
      <h1>{title}</h1>
      {right}
    </header>
  );
}

export function Switch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`${s.switch} ${on ? s.switchOn : ""}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function Seg<T extends string>({ items, value, onChange, tall }: { items: { v: T; t: ReactNode }[]; value: T; onChange: (v: T) => void; tall?: boolean }) {
  return (
    <div className={`${s.seg} ${tall ? s.seg52 : ""}`}>
      {items.map((i) => (
        <button key={i.v} type="button" aria-pressed={i.v === value} className={i.v === value ? s.segOn : ""} onClick={() => onChange(i.v)}>{i.t}</button>
      ))}
    </div>
  );
}

export function Btn({ children, onClick, sec, disabled, type = "button" }: { children: ReactNode; onClick?: () => void; sec?: boolean; disabled?: boolean; type?: "button" | "submit" }) {
  return <button type={type} className={`${s.btn} ${sec ? s.btnSec : ""}`} onClick={onClick} disabled={disabled}>{children}</button>;
}

export type NavTab = "home" | "meds" | "vitals" | "history" | "me";
export function Nav({ active, go }: { active: NavTab | null; go: (t: NavTab) => void }) {
  const items: [NavTab, string, string][] = [["home", "home", "วันนี้"], ["meds", "pill", "ยา"], ["vitals", "heart", "ค่าสุขภาพ"], ["history", "clock", "ประวัติ"], ["me", "user", "ฉัน"]];
  return (
    <nav className={s.nav} aria-label="เมนูหลัก">
      {items.map(([k, ic, label]) => {
        const on = k === active;
        return (
          <button key={k} type="button" className={on ? s.on : ""} aria-current={on ? "page" : undefined} onClick={() => go(k)}>
            <Icon n={ic} size={24} w={on ? 2.2 : 1.7} />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** โลโก้คลินิก: โหมดสว่างใช้รูปเต็ม · โหมดมืดใช้ไอคอน + ตัวอักษรสีสว่าง (ไม่วางรูปบนกล่องขาว) */
export function Logo({ big }: { big?: boolean }) {
  return (
    <span className={big ? s.bigLogo : ""} role="img" aria-label="HappiWell Clinic แฮปปี้เวลล์ คลินิกเวชกรรม" style={{ display: "block" }}>
      <img src="/health/logo.png" alt="" className={s.logoImg} />
      <span className={s.logoDark}>
        <img src="/health/logo-mark.png" alt="" />
        <span className={s.word}><span><span style={{ color: "var(--happi)" }}>Happi</span><span style={{ color: "var(--well)" }}>Well</span></span><span style={{ color: "var(--happi)" }}>Clinic</span></span>
      </span>
    </span>
  );
}

/** กราฟ 7 วัน: เส้นละสี ชื่อ + ค่าล่าสุดเขียนปลายเส้น · เส้นประ = เกณฑ์ · แถบ = ช่วงเป้าหมาย */
export function Chart({ series, lines, min, max, band, labels }: {
  series: { values: (number | null)[]; color: string; name: string }[]; lines: { v: number; color: string }[]; min: number; max: number; band?: [number, number]; labels: string[];
}) {
  const W = 326, H = 150, x0 = 30, x1 = 262;
  const n = Math.max(labels.length - 1, 1);
  const X = (i: number) => x0 + ((x1 - x0) * i) / n;
  const Y = (v: number) => 12 + ((H - 36) * (max - Math.min(max, Math.max(min, v)))) / (max - min);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="กราฟ 7 วัน" style={{ display: "block", marginTop: 8, maxWidth: 420 }}>
      {band ? <rect x={x0} y={Y(band[1])} width={x1 - x0} height={Y(band[0]) - Y(band[1])} rx={4} style={{ fill: "var(--band)" }} /> : null}
      {lines.map((l) => (
        <g key={l.v}>
          <line x1={x0} x2={x1} y1={Y(l.v)} y2={Y(l.v)} style={{ stroke: l.color }} strokeWidth={1.2} strokeDasharray="4 4" opacity={0.7} />
          <text x={0} y={Y(l.v) + 4} fontSize={13} style={{ fill: "var(--m)" }}>{l.v}</text>
        </g>
      ))}
      {series.map((sr) => {
        const pts = sr.values.map((v, i) => (v == null ? null : [X(i), Y(v)] as const)).filter(Boolean) as (readonly [number, number])[];
        const lastIdx = sr.values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).at(-1);
        const last = lastIdx == null ? null : sr.values[lastIdx]!;
        return (
          <g key={sr.name}>
            {pts.length > 1 ? <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" style={{ stroke: sr.color }} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" /> : null}
            {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={4.5} style={{ fill: "var(--c)", stroke: sr.color }} strokeWidth={2.5} />)}
            {last != null ? (
              <>
                <text x={x1 + 12} y={Y(last) - 2} fontSize={13} fontWeight={600} style={{ fill: sr.color }}>{sr.name}</text>
                <text x={x1 + 12} y={Y(last) + 15} fontSize={15} fontWeight={700} style={{ fill: sr.color }}>{last}</text>
              </>
            ) : null}
          </g>
        );
      })}
      {labels.map((d, i) => <text key={i} x={X(i)} y={H - 4} textAnchor="middle" fontSize={13} style={{ fill: "var(--m)" }}>{d}</text>)}
    </svg>
  );
}
