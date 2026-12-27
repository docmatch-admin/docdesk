"use client";

import {
  autoDays, daysNote, decodeUsageCode, endDateOf, joinMethod, MEAL_OPTIONS, METHODS, splitMethod, thDateFull, TIME_PRESETS, usageText, type Plan as RxPlan,
} from "@/lib/health-book-staff-rules";

/** วิธีใช้ในฟอร์ม: + จำนวนวัน (ข้อความ) · auto = จำนวนวันคำนวณเอง · code = รหัสวิธีใช้ที่พิมพ์อยู่ · from = มาจากไหน */
export type Plan = RxPlan & { days: string; auto: boolean; code: string; from: "rx" | "person" | "preset" | null; on?: string; rx?: string; visit?: boolean };
export const planBody = (p: Plan) => ({ dose: p.dose, method: p.method, meal: p.meal, times: p.prn ? [] : p.times, prn: p.prn, altDay: p.altDay, note: p.note, days: p.days === "" ? null : Number(p.days) });

export function PlanFields({ plan, onPlan, qty, unit, start }: { plan: Plan; onPlan: (p: Plan) => void; qty: number | null; unit: string | null; start: string }) {
  // จำนวนวันคำนวณเองจากจำนวนที่จ่าย จนกว่าเจ้าหน้าที่จะพิมพ์เอง
  const recalc = (p: Plan): Plan => {
    if (!p.auto) return p;
    const d = autoDays(qty, unit, p.dose, p.times.length, p);
    return { ...p, days: d ? String(d) : "" };
  };
  const set = (patch: Partial<Plan>) => onPlan(recalc({ ...plan, ...patch }));
  const { method, side } = splitMethod(plan.method);
  const m = METHODS.find((x) => x.key === method) ?? METHODS[0];
  const decoded = plan.code.trim() ? decodeUsageCode(plan.code, unit) : null;
  const typeCode = (code: string) => {
    const d = decodeUsageCode(code, unit);
    onPlan(d ? recalc({ ...plan, ...d, dose: d.dose || plan.dose, note: d.note || plan.note, code }) : { ...plan, code });
  };
  const setTime = (t: string) => set({ prn: false, times: plan.times.includes(t) ? plan.times.filter((x) => x !== t) : [...plan.times, t].sort() });
  const days = plan.days === "" ? null : Number(plan.days);
  const end = endDateOf(start, days);
  return (
    <>
      <label className="hb-field">รหัสวิธีใช้
        <input className="hb-code" value={plan.code} placeholder="เช่น 13pt · 1/2 1a · edb4 · ap2 · mdi2x2 · 1prn" maxLength={20} autoComplete="off" spellCheck={false}
          onChange={(e) => typeCode(e.target.value)} />
        {/* ยาจาก visit: วิธีใช้ของหมอ (EHP) เติมให้เลยไม่ต้องขึ้นอะไร · ดึงจาก EHP ไม่ได้ = เตือนให้ตรวจกับ EHP */}
        <span className={`hb-code-hint ${plan.code.trim() && !decoded ? "bad" : !plan.code.trim() && plan.visit && plan.from !== "rx" ? "warn" : ""}`}>
          {!plan.code.trim() ? (plan.from === "rx" ? "" : plan.visit ? `ไม่ได้รับวิธีใช้จาก EHP ตรวจสอบกับ EHP อีกครั้ง${plan.from === "person" ? ` · เติมจากที่คนนี้ใช้ครั้งก่อน${plan.on ? ` (${thDateFull(plan.on)})` : ""}` : plan.from === "preset" ? " · เติมจากวิธีใช้ตั้งต้นของยานี้" : ""}` : plan.from === "person" ? `เติมจากที่คนนี้ใช้ครั้งก่อน${plan.on ? ` (${thDateFull(plan.on)})` : ""} ตรวจแล้วแก้ได้` : plan.from === "preset" ? "เติมจากวิธีใช้ตั้งต้นของยานี้ ตรวจแล้วแก้ได้" : "พิมพ์รหัสแล้วระบบเติมให้ หรือเลือกเองด้านล่าง")
            : decoded ? usageText(decoded) : "ไม่รู้จักรหัสนี้"}
        </span>
      </label>
      <div className="hb-three">
        <label className="hb-field">วิธีใช้
          <select value={m.key} onChange={(e) => { const k = e.target.value; const nm = METHODS.find((x) => x.key === k)!; set({ method: joinMethod(k, nm.sides?.[0] ?? ""), meal: nm.oral ? plan.meal ?? "after" : null }); }}>
            {METHODS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </label>
        {m.sides ? (
          <label className="hb-field">ข้าง
            <select value={side || m.sides[0]} onChange={(e) => set({ method: joinMethod(m.key, e.target.value) })}>
              {m.sides.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
        ) : (
          <label className="hb-field">การรับประทาน
            <select value={m.oral ? plan.meal ?? "" : ""} disabled={!m.oral} onChange={(e) => set({ meal: (e.target.value || null) as RxPlan["meal"] })}>
              {m.oral ? MEAL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>) : <option value="">ไม่ต้องระบุ</option>}
            </select>
          </label>
        )}
        <label className="hb-field">ขนาดยา<input value={plan.dose} placeholder={m.oral ? "1 เม็ด" : "เช่น 1-2 หยด"} maxLength={40} onChange={(e) => set({ dose: e.target.value })} /></label>
      </div>
      <div className="hb-field">เวลาใช้ยา
        <div className="hb-times">
          {TIME_PRESETS.map((p) => (
            <button key={p.time} type="button" className={!plan.prn && plan.times.includes(p.time) ? "on" : ""} aria-pressed={!plan.prn && plan.times.includes(p.time)} onClick={() => setTime(p.time)}>{p.label}<br />{p.time}</button>
          ))}
        </div>
        <div className="hb-flags">
          <button type="button" className={plan.prn ? "on" : ""} aria-pressed={plan.prn} onClick={() => set({ prn: !plan.prn, altDay: false })}>เมื่อมีอาการ</button>
          <button type="button" className={plan.altDay ? "on" : ""} aria-pressed={plan.altDay} disabled={plan.prn} onClick={() => set({ altDay: !plan.altDay })}>วันเว้นวัน</button>
        </div>
      </div>
      <div className="hb-two">
        <label className="hb-field">จำนวนวัน<input inputMode="numeric" value={plan.days} placeholder={plan.prn ? "ไม่กำหนด" : "ใช้ต่อเนื่อง"} onChange={(e) => onPlan({ ...plan, days: e.target.value.replace(/\D/g, "").slice(0, 3), auto: false })} /></label>
        <div className="hb-field">ใช้ถึง<div className="hb-readonly">{end ? thDateFull(end) : plan.prn ? "ไม่กำหนด" : "ใช้ต่อเนื่อง"}</div></div>
      </div>
      <label className="hb-field">คำแนะนำเพิ่มเติม<input value={plan.note} placeholder="เช่น รับประทานจนหมด · เขย่าขวดก่อนใช้" maxLength={200} onChange={(e) => onPlan({ ...plan, note: e.target.value })} /></label>
      <div className="hb-note">{plan.prn || plan.times.length ? daysNote({ qty, unit, dose: plan.dose, times: plan.times.length, days, start, auto: plan.auto, altDay: plan.altDay, prn: plan.prn }) : "เลือกเวลาใช้ยาอย่างน้อย 1 เวลา หรือเลือก เมื่อมีอาการ"}</div>
    </>
  );
}
