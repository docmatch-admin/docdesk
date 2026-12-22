"use client";
// แต้มสุขภาพ: แต้มเป็นหลัก · เงินบอกที่รางวัลถัดไป · แต้มหมดอายุทุกสิ้นปี
import { useState } from "react";
import s from "./health.module.css";
import { CHead, Card, Icon, Seg, Top } from "./ui";

export interface PointsLog { date: string; pts: number; what: string; note?: string | null }
export interface Reward { id: string; name: string; off: number; cost: number }
export interface PointsCode { code: string; name: string; off: number; cost: number; expires: string }
export interface PointsData {
  eligible?: boolean; started?: boolean; startOn?: string; balance: number; expires: string; log: PointsLog[]; rewards: Reward[];
  how?: { group: string; items: { what: string; when: string; pts: number }[] }[]; codes?: PointsCode[];
}

/** วันที่ตัวเลข วว/ดด/ปป (พ.ศ.) */
const dmy = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${String(Number(d.slice(0, 4)) + 543).slice(2)}`;
const n = (v: number) => v.toLocaleString("en-US");
const daysTo = (to: string, today: string) => Math.round((Date.parse(to) - Date.parse(today)) / 86400_000);

/** รางวัลถัดไปที่แต้มยังไม่พอ (ถ้าพอทุกอย่างแล้ว = รางวัลแพงสุด) */
function nextReward(d: PointsData) {
  const sorted = [...d.rewards].sort((a, b) => a.cost - b.cost);
  return sorted.find((r) => r.cost > d.balance) ?? sorted.at(-1) ?? null;
}

type Tab = "log" | "how" | "reward";
const fmtCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

/** หน้าแต้มสุขภาพ */
export function PointsScreen({ d, today, onBack, onRedeem, onCancel }: {
  d: PointsData; today: string; onBack: () => void;
  onRedeem: (r: Reward) => Promise<PointsCode | null>; onCancel: (code: string) => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("log");
  const [code, setCode] = useState<PointsCode | null>(null);
  const [ask, setAsk] = useState<Reward | null>(null);
  const [busy, setBusy] = useState(false);
  const redeem = async (r: Reward) => { setBusy(true); const c = await onRedeem(r).finally(() => setBusy(false)); setAsk(null); if (c) setCode(c); };
  const cancel = async (c: string) => { setBusy(true); await onCancel(c).finally(() => setBusy(false)); setCode(null); };
  if (d.eligible === false) return (
    <>
      <Top title="แต้มสุขภาพ" onBack={onBack} />
      <Card first><div className={s.sm}>แต้มสุขภาพใช้ได้กับคนไข้ที่มีประวัติที่คลินิก ให้เจ้าหน้าที่ผูกสมุดกับประวัติก่อน</div></Card>
    </>
  );
  const started = d.started !== false;
  const next = nextReward(d);
  const pct = next ? Math.min(100, Math.round((d.balance / next.cost) * 100)) : 100;
  const left = next ? next.cost - d.balance : 0;
  const soon = today.slice(5, 7) === "12";
  return (
    <>
      <Top title="แต้มสุขภาพ" onBack={onBack} />
      <Card first>
        <div className={s.muted} style={{ fontSize: 16 }}>แต้มที่ใช้ได้</div>
        <div className={s.ptsBig} style={{ marginTop: 4 }}><b>{n(d.balance)}</b><span className={s.muted}>แต้ม</span></div>
        {next ? <>
          <div className={s.ptsBar}><i style={{ width: `${pct}%` }} /></div>
          <div className={s.sm}>{left > 0 ? <>อีก <b className={s.ptsGet}>{n(left)} แต้ม</b> แลกส่วนลด {n(next.off)} บาท</> : <>แต้มพอแลกทุกรางวัลแล้ว</>}</div>
          <div className={`${s.sm} ${s.muted}`}>{next.name}{soon ? "" : ` · ใช้ได้ถึง ${dmy(d.expires)}`}</div>
        </> : null}
      </Card>
      {!started && d.startOn ? <div className={`${s.sm} ${s.muted}`} style={{ margin: "12px 20px 0" }}>เริ่มเก็บแต้ม {dmy(d.startOn)}</div> : null}
      {(d.codes ?? []).length ? (
        <Card flat mt8>
          <div className={`${s.sm} ${s.muted}`}>รหัสส่วนลดที่ยังไม่ได้ใช้</div>
          <div className={s.rows}>
            {(d.codes ?? []).map((c) => (
              <button key={c.code} type="button" className={s.ptsRow} style={{ all: "unset", display: "flex", alignItems: "center", gap: 12, padding: "12px 0", cursor: "pointer", width: "100%" }} onClick={() => setCode(c)}>
                <span style={{ flex: 1 }}><b style={{ fontWeight: 600 }}>{fmtCode(c.code)}</b><small style={{ display: "block" }}>{c.name} · ลด {n(c.off)} บาท · ใช้ได้ถึง {dmy(c.expires)}</small></span>
                <Icon n="chev" color="var(--q)" />
              </button>
            ))}
          </div>
        </Card>
      ) : null}
      {soon && started ? <div className={s.ptsWarn}><Icon n="clock" size={20} /><span>แต้มทั้งหมดหมดอายุ {dmy(d.expires)} อีก {daysTo(d.expires, today)} วัน</span></div> : null}
      <div style={{ margin: "14px 16px 0" }}><Seg items={[{ v: "log", t: "ประวัติ" }, { v: "how", t: "วิธีได้แต้ม" }, { v: "reward", t: "แลกรางวัล" }]} value={tab} onChange={setTab} /></div>

      {tab === "log" ? (
        <Card flat mt8>
          <div className={s.rows}>
            {!d.log.length ? <div className={`${s.sm} ${s.muted}`} style={{ padding: "8px 0" }}>ยังไม่มีแต้ม มาตามนัดและตรวจตามรอบเพื่อเริ่มเก็บแต้ม</div> : null}
            {d.log.map((l, i) => (
              <div key={i} className={s.ptsRow}>
                <span><b style={{ fontWeight: 600 }}>{l.what}</b><small>{dmy(l.date)}{l.note ? ` · ${l.note}` : ""}</small></span>
                <span className={l.pts > 0 ? s.ptsPlus : s.ptsMinus}>{l.pts > 0 ? "+" : "−"}{n(Math.abs(l.pts))}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {tab === "how" ? (d.how ?? []).map(({ group, items }) => (
        <div key={group}>
          <div className={`${s.label} ${s.labelTight}`}>{group}</div>
          <Card flat mt8>
            <div className={s.rows}>
              {items.map(({ what, when, pts }) => (
                <div key={what} className={s.ptsRow}>
                  <span><b style={{ fontWeight: 600 }}>{what}</b><small>{when}</small></span>
                  <span className={s.ptsGet}>+{pts}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )) : null}
      {tab === "how" ? <div className={`${s.sm} ${s.muted}`} style={{ margin: "12px 20px 0", lineHeight: 1.6 }}>นับเฉพาะค่าที่วัดและตรวจที่คลินิก · แต้มหมดอายุทุกสิ้นปี</div> : null}

      {tab === "reward" ? (
        <>
          <Card flat mt8>
            <div className={s.rows}>
              {[...d.rewards].sort((a, b) => a.cost - b.cost).map((r) => {
                const ok = d.balance >= r.cost;
                return (
                  <div key={r.id} className={s.ptsRow}>
                    <span><b style={{ fontWeight: 600 }}>{r.name}</b><small>ลด {n(r.off)} บาท · ใช้ {n(r.cost)} แต้ม</small></span>
                    <button type="button" className={s.ptsBtn} disabled={!ok || !started} onClick={() => setAsk(r)}>{ok ? "แลก" : `อีก ${n(r.cost - d.balance)}`}</button>
                  </div>
                );
              })}
            </div>
          </Card>
          <div className={`${s.sm} ${s.muted}`} style={{ margin: "12px 20px 0", lineHeight: 1.6 }}>ใช้ได้ 1 รางวัลต่อใบเสร็จ · ใช้กับรายการที่ชำระเงินเอง</div>
        </>
      ) : null}

      {ask ? (
        <>
          <div className={s.sheetBg} onClick={() => !busy && setAsk(null)} />
          <div className={s.sheet} role="dialog" aria-label="แลกรางวัล">
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8 }}>แลก{ask.name}</div>
            <div className={`${s.sm} ${s.muted}`} style={{ marginTop: 4 }}>ลด {n(ask.off)} บาท · ใช้ {n(ask.cost)} แต้ม · เหลือ {n(d.balance - ask.cost)} แต้ม</div>
            <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
              <button type="button" className={`${s.btn} ${s.btnSec}`} disabled={busy} onClick={() => setAsk(null)}>ยกเลิก</button>
              <button type="button" className={s.btn} disabled={busy} onClick={() => void redeem(ask)}>{busy ? "กำลังแลก…" : "แลกเลย"}</button>
            </div>
          </div>
        </>
      ) : null}

      {code ? (
        <>
          <div className={s.sheetBg} onClick={() => !busy && setCode(null)} />
          <div className={s.sheet} role="dialog" aria-label="รหัสส่วนลด">
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8 }}>ส่วนลด{code.name} {n(code.off)} บาท</div>
            <div className={`${s.sm} ${s.muted}`} style={{ marginTop: 4 }}>แสดงรหัสนี้ที่เคาน์เตอร์ตอนชำระเงิน</div>
            <div className={s.ptsCode}>{fmtCode(code.code)}</div>
            <div className={`${s.sm} ${s.muted}`}>ใช้ได้ถึง {dmy(code.expires)} · ใช้ {n(code.cost)} แต้ม</div>
            <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
              <button type="button" className={`${s.btn} ${s.btnSec}`} disabled={busy} onClick={() => void cancel(code.code)}>ยกเลิก คืนแต้ม</button>
              <button type="button" className={s.btn} disabled={busy} onClick={() => setCode(null)}>เสร็จ</button>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
