"use client";

import { DateInput } from "@/components/date-input";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../icons";
import { SetGroup, useAreaAccess, useSaveUnit } from "./settings-save";
import { DEFAULT_POINTS, RULE_GROUPS, RULE_TEXT, normalizePoints, type PointsConfig } from "@/lib/health-points-rules";

/** ตั้งค่าแต้มสุขภาพ: แต้มแต่ละรายการ · เพดาน · เกณฑ์ · รางวัล · บันทึกด้วยปุ่มบันทึกรวม · agent ดูได้ แก้ได้เฉพาะ admin */
export function PointsSettings() {
  const [c, setC] = useState<PointsConfig | null>(null);
  const [base, setBase] = useState<string | null>(null);
  const canEdit = useAreaAccess("hbPoints") === "edit";
  useEffect(() => {
    fetch("/api/health-points/settings").then((r) => (r.ok ? r.json() : null)).then((j) => {
      const v = normalizePoints(j ?? DEFAULT_POINTS); setC(v); setBase(JSON.stringify(v));
    }).catch(() => { setC(DEFAULT_POINTS); setBase(JSON.stringify(DEFAULT_POINTS)); });
  }, []);
  const cur = useMemo(() => JSON.stringify(c), [c]);
  const dirty = canEdit && base !== null && cur !== base;
  useSaveUnit("health-points", "แต้มสุขภาพ", "healthbook", dirty, async () => {
    const r = await fetch("/api/health-points/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!r?.ok) return `แต้มสุขภาพ: ${j?.error ?? "บันทึกไม่สำเร็จ"}`;
    const v = normalizePoints(j); setC(v); setBase(JSON.stringify(v));
    return null;
  });
  if (!c) return <p className="muted small">กำลังโหลด…</p>;
  const intIn = (v: number, set: (n: number) => void, max = 4) => (
    <input inputMode="numeric" value={Number.isFinite(v) ? String(v) : ""} onChange={(e) => set(Number(e.target.value.replace(/\D/g, "").slice(0, max)))} />
  );
  const decIn = (v: number, set: (n: number) => void) => (
    <input inputMode="decimal" defaultValue={String(v)} onBlur={(e) => { const x = Number(e.target.value); if (Number.isFinite(x)) set(x); }} />
  );
  const setPts = (k: keyof PointsConfig["pts"]) => (n: number) => setC({ ...c, pts: { ...c.pts, [k]: n } });
  const setRw = (i: number, p: Partial<PointsConfig["rewards"][number]>) => setC({ ...c, rewards: c.rewards.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const newId = () => { for (let i = 1; ; i++) if (!c.rewards.some((r) => r.id === `r${i}`)) return `r${i}`; };
  return (
    <div className="hb-settings">
      <SetGroup title="แต้มสุขภาพ" area="hbPoints" dirty={dirty} info="คนไข้ที่มี HN และผูก LINE เก็บแต้มจากข้อมูลที่คลินิก (นัด แล็บ ความดันที่คลินิก วัคซีน) และการบันทึกในสมุด · แต้มหมดอายุทุกสิ้นปี">
        <div className="hb-two">
          <label className="hb-field">เริ่มนับแต้มวันที่<DateInput value={c.startOn} onChange={(v) => v && setC({ ...c, startOn: v })} /></label>
          <label className="hb-field">แต้มสูงสุดต่อเดือน{intIn(c.monthCap, (n) => setC({ ...c, monthCap: n }), 5)}</label>
        </div>
        <div className="hb-two">
          <label className="hb-field">มาตามนัดนับได้ (ครั้งต่อเดือน){intIn(c.visitsPerMonth, (n) => setC({ ...c, visitsPerMonth: n }), 2)}</label>
          <label className="hb-field">บันทึกในสมุดอย่างน้อย (วันต่อสัปดาห์){intIn(c.logDays, (n) => setC({ ...c, logDays: n }), 1)}</label>
        </div>
      </SetGroup>
      <SetGroup title="เกณฑ์คุมโรค" area="hbPoints" info="ใช้ค่าที่วัดและตรวจที่คลินิกเท่านั้น">
        <div className="hb-two">
          <label className="hb-field">ความดัน ตัวบนน้อยกว่า{intIn(c.bpTarget[0], (n) => setC({ ...c, bpTarget: [n, c.bpTarget[1]] }), 3)}</label>
          <label className="hb-field">และตัวล่างน้อยกว่า{intIn(c.bpTarget[1], (n) => setC({ ...c, bpTarget: [c.bpTarget[0], n] }), 3)}</label>
        </div>
        <div className="hb-two">
          <label className="hb-field">คนไข้เบาหวาน ตัวบนน้อยกว่า{intIn(c.bpTargetDm[0], (n) => setC({ ...c, bpTargetDm: [n, c.bpTargetDm[1]] }), 3)}</label>
          <label className="hb-field">และตัวล่างน้อยกว่า{intIn(c.bpTargetDm[1], (n) => setC({ ...c, bpTargetDm: [c.bpTargetDm[0], n] }), 3)}</label>
        </div>
        <div className="hb-two">
          <label className="hb-field">HbA1c น้อยกว่า (%){decIn(c.a1cTarget, (n) => setC({ ...c, a1cTarget: n }))}</label>
          <label className="hb-field">HbA1c ลดลงอย่างน้อย (%){decIn(c.a1cDrop, (n) => setC({ ...c, a1cDrop: n }))}</label>
        </div>
      </SetGroup>
      {RULE_GROUPS.map(([group, ids]) => (
        <SetGroup key={group} title={`แต้ม · ${group}`} area="hbPoints">
          <div className="hb-rows">
            {ids.map((id) => (
              <div key={id}>
                <span className="grow">{RULE_TEXT[id][0]} <span className="muted small">{RULE_TEXT[id][1]}</span></span>
                <label className="hb-field hb-pts-in" aria-label={`แต้ม ${RULE_TEXT[id][0]}`}>{intIn(c.pts[id], setPts(id))}</label>
              </div>
            ))}
          </div>
        </SetGroup>
      ))}
      <SetGroup title="รางวัล" area="hbPoints" info="ส่วนลดที่แลกได้ ใช้ได้ 1 รางวัลต่อใบเสร็จ · รางวัลที่ปิดไว้คนไข้ไม่เห็น">
        <div className="hb-rows">
          {c.rewards.map((r, i) => (
            <div key={r.id} className="hb-reward">
              <label className="hb-field grow">ชื่อ<input value={r.name} maxLength={60} onChange={(e) => setRw(i, { name: e.target.value })} /></label>
              <label className="hb-field hb-pts-in">ลด (บาท){intIn(r.off, (n) => setRw(i, { off: n }), 6)}</label>
              <label className="hb-field hb-pts-in">ใช้ (แต้ม){intIn(r.cost, (n) => setRw(i, { cost: n }), 7)}</label>
              <label className="small nowrap"><input type="checkbox" checked={r.active} onChange={(e) => setRw(i, { active: e.target.checked })} /> เปิด</label>
              <button type="button" className="icon-btn" aria-label={`ลบ ${r.name}`} onClick={() => setC({ ...c, rewards: c.rewards.filter((_, j) => j !== i) })}><Icon name="x" size={16} /></button>
            </div>
          ))}
        </div>
        <div className="hb-actions" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="btn ghost" onClick={() => setC({ ...c, rewards: [...c.rewards, { id: newId(), name: "", off: 0, cost: 0, active: true }] })}>+ เพิ่มรางวัล</button>
        </div>
      </SetGroup>
    </div>
  );
}
