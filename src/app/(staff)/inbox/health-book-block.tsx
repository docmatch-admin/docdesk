"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { levelArrow, levelTone, shortHn, splitLevelLabel, type AnyLevel } from "@/lib/health-book-rules";
import { thDateShort, whenShort } from "@/lib/health-book-staff-rules";
import type { PanelData } from "@/lib/health-book-staff";
import { bangkokToday } from "@/lib/appointment-rules";

const chipOf = (level: string) => levelTone(level as AnyLevel);
const bkkDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);
const slotText = (day: string, slot: string, today: string) => `${whenShort(`${day}T${slot}:00+07:00`, today)}`;

/**
 * กล่องสมุดสุขภาพในแผงข้อมูลลูกค้า: เฉพาะสิ่งที่ต้องใช้ระหว่างแชท (สิ่งผิดปกติ ค่าล่าสุด การรับประทานยา ยาในสมุด)
 * ข้อมูลละเอียดอยู่ในหน้าสมุดสุขภาพ · พับเก็บได้ (จำต่อเจ้าหน้าที่) · ไม่ใช่แชท LINE หรือยังไม่ผูก HN = ไม่แสดงกล่อง
 * โหลด request เดียวต่อการเปิดแชท · ข้อมูลนี้ไม่เข้า AI
 */
export function HealthBookBlock({ conversationId, blurred }: { conversationId: string; blurred: boolean }) {
  const [d, setD] = useState<PanelData | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let alive = true;
    setD(null);
    const load = () => fetch(`/api/conversations/${conversationId}/health-book`).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j) { setD(j.book ?? null); if (j.book) setCollapsed(!!j.book.collapsed); } }).catch(() => {});
    load();
    window.addEventListener("docdesk:hb-changed", load);
    return () => { alive = false; window.removeEventListener("docdesk:hb-changed", load); };
  }, [conversationId]);

  if (!d) return null;
  const today = bangkokToday();
  const fold = () => {
    const next = !collapsed;
    setCollapsed(next);
    fetch(`/api/conversations/${conversationId}/health-book`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collapsed: next }) }).catch(() => {});
  };
  const a = d.adherence;
  const summary = [
    d.alert ? `${d.alert.kind === "bp" ? "ความดัน" : "น้ำตาล"} ${d.alert.value} ${d.alert.label}` : d.bp ? `ความดัน ${d.bp.value} ${d.bp.label}` : null,
    a.pct != null ? `ใช้ยาครบ ${a.pct}%` : null,
    d.vaccine ? `วัคซีนนัด ${thDateShort(d.vaccine.due, today)}` : null,
  ].filter(Boolean).join(" · ");
  const empty = !d.alert && !d.bp && !d.sugar && a.pct == null && !d.vaccine && !d.lab && !d.meds.length;

  return (
    <section className={`side-block hb-side ${blurred ? "sensitive-blur" : ""}`}>
      <div className="visit-head">
        <button type="button" className="hb-fold" aria-expanded={!collapsed} aria-controls={`hb-body-${conversationId}`} aria-label={`${collapsed ? "ขยาย" : "พับเก็บ"} สมุดสุขภาพ`} onClick={fold}>
          <Icon name={collapsed ? "chevronRight" : "chevronDown"} size={16} /><h3>สมุดสุขภาพ</h3>
        </button>
        {d.pending > 0 && <span className="lab-chip wait">รอบันทึกยา {d.pending}</span>}
        <Link href={`/health-book/${shortHn(d.hn!)}`} className="link-btn">เปิดสมุดสุขภาพ</Link>
      </div>
      {collapsed && <div className="hb-sum">{summary || (empty ? "ยังไม่มีข้อมูลในสมุด" : "")}</div>}
      <div className="hb-body" id={`hb-body-${conversationId}`} hidden={collapsed}>
        {d.alert && (
          <div className={`hb-alert ${levelTone(d.alert.level)}`}>
            <span className="lab-chip">{d.alert.kind === "bp" ? "ความดัน" : "น้ำตาล"}{d.alert.label}</span>
            <span className="small">{d.alert.value} {whenShort(d.alert.at, today)}{d.alert.count7 > 1 ? ` · ${d.alert.label} ${d.alert.count7} ครั้งใน 7 วัน` : ""}</span>
          </div>
        )}
        {empty ? <div className="muted small">ยังไม่มีข้อมูลในสมุด</div> : (
          <dl className="hb-kv">
            {d.bp && <><dt>ความดัน</dt><dd><b>{d.bp.value}</b> <span className={`lab-chip ${chipOf(d.bp.level)}`}>{levelArrow(d.bp.level) ? `${levelArrow(d.bp.level)} ` : ""}{splitLevelLabel(d.bp.label)[0]}</span>{splitLevelLabel(d.bp.label)[1] ? <span className="lv-advice">{splitLevelLabel(d.bp.label)[1]}</span> : null} <span className="muted">{whenShort(d.bp.at, today)}{d.bp.avg7 ? ` · เฉลี่ย 7 วัน ${d.bp.avg7}` : ""}</span></dd></>}
            {d.sugar && <><dt>น้ำตาล</dt><dd><b>{d.sugar.value}</b> <span className={`lab-chip ${chipOf(d.sugar.level)}`}>{levelArrow(d.sugar.level) ? `${levelArrow(d.sugar.level)} ` : ""}{splitLevelLabel(d.sugar.label)[0]}</span>{splitLevelLabel(d.sugar.label)[1] ? <span className="lv-advice">{splitLevelLabel(d.sugar.label)[1]}</span> : null} <span className="muted">{d.sugar.meal === "before" ? "ก่อนอาหาร " : d.sugar.meal === "after" ? "หลังอาหาร " : ""}{whenShort(d.sugar.at, today)}</span></dd></>}
            {a.pct != null && <><dt>ใช้ยาครบ</dt><dd><b>{a.pct}%</b> <span className="muted">7 วัน{a.missed ? ` · ขาด ${a.missed} มื้อ` : " · ไม่ขาดมื้อ"}{a.lastMissed ? ` (ล่าสุด ${slotText(a.lastMissed.day, a.lastMissed.slot, today)})` : ""}</span></dd></>}
            {d.vaccine && <><dt>วัคซีน</dt><dd>{d.vaccine.name} เข็ม {d.vaccine.doseNo} <span className="muted">นัด {thDateShort(d.vaccine.due, today)}</span></dd></>}
            {d.lab && <><dt>ผลแล็บ</dt><dd>{d.lab.date ? thDateShort(bkkDay(d.lab.date), today) : "–"} <span className="muted">{d.lab.sentAt ? "ส่งแล้ว" : "อยู่ในสมุด"} · {d.lab.viewedAt ? `คนไข้เปิดดู ${whenShort(d.lab.viewedAt, today)}` : "คนไข้ยังไม่เปิด"}</span>
              {d.lab.abnormal.length > 0 && (
                <span className="hb-abn">
                  {d.lab.abnormal.map((v) => <span key={v.name} className={`lab-chip ${levelTone(v.level)}`} title={`${v.name} ${v.text} ${v.unit}`}>{v.name} {v.text}{levelArrow(v.level) ? ` ${levelArrow(v.level)}` : ""}</span>)}
                </span>
              )}</dd></>}
          </dl>
        )}
        {d.meds.length > 0 && (
          <>
            <div className="hb-medhead"><b>ยาในสมุด {d.meds.length} รายการ</b></div>
            <ul className="hb-meds">
              {d.meds.map((m, i) => (
                <li key={`${m.name}-${i}`}>
                  <b className="one" title={m.name}>{m.name}</b>
                  <span className="muted one">{[m.usage, m.source === "self" ? "คนไข้บันทึกเอง" : m.remind ? "เตือน LINE" : null].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
