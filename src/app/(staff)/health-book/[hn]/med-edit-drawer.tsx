"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../icons";
import { dmy } from "@/lib/date-format";
import { autoDays, endDateOf, guessPlan, usageText, type Plan as RxPlan } from "@/lib/health-book-staff-rules";
import type { DrugHit, EditMed, VisitMeds } from "@/lib/visit-med-edit";
import { planBody, PlanFields, type Plan } from "./plan-fields";

/** แถวยาในหน้าต่าง: ค่าที่กำลังแก้ · was = ค่าเดิม (null = เพิ่มใหม่) · pick = เลือกอะไรเมื่อ EHP เปลี่ยน */
interface Line { key: string; was: EditMed | null; icode: string; name: string; unit: string | null; qty: string; plan: Plan; removed: boolean; pick: "ehp" | "keep" | null }

const hm = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(11, 16);
const bkk = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);
const num = (q: string) => (q.trim() ? Number(q) : null);
const formPlan = (p: RxPlan, days: number | null, auto: boolean): Plan => ({ ...p, days: days ? String(days) : "", auto, code: "", from: null });
const daysFor = (qty: string, unit: string | null, p: Plan) => { const d = autoDays(num(qty), unit, p.dose, p.times.length, p); return d ? String(d) : null; };
const lineOf = (m: EditMed): Line => {
  const calc = autoDays(m.qty, m.unit, m.plan.dose, m.plan.times.length, m.plan);
  // จำนวนวันเดิมตรงกับที่คำนวณได้ = คำนวณต่อเมื่อแก้จำนวน · ไม่ตรง = เจ้าหน้าที่ตั้งเอง ไม่ทับ
  return { key: m.id, was: m, icode: m.icode, name: m.name, unit: m.unit, qty: m.qty == null ? "" : String(m.qty), plan: formPlan(m.plan, m.days, calc != null && calc === m.days), removed: !m.active, pick: null };
};
const useOf = (p: RxPlan) => (p.prn || p.times.length ? usageText(p) : "");
type Kind = "" | "remove" | "add" | "swap" | "qty" | "use";
function kindOf(l: Line): Kind {
  if (l.removed) return l.was?.active ? "remove" : "";
  if (!l.was) return "add";
  if (l.icode !== l.was.icode) return "swap";
  if (num(l.qty) !== l.was.qty) return "qty";
  if (useOf(l.plan) !== useOf(l.was.plan) || l.plan.note.trim() !== l.was.plan.note.trim() || l.plan.days !== (l.was.days ? String(l.was.days) : "")) return "use";
  return "";
}

/** แก้ยาที่จ่ายของ visit (drawer ขวา): จำนวน · วิธีใช้ · เปลี่ยนยา · เพิ่ม · เอาออก แล้วพิมพ์ใหม่เฉพาะตัวที่แก้ */
export function MedEditDrawer({ hn, vn, name, onClose, onSaved }: { hn: string; vn: string; name: string; onClose: () => void; onSaved: (print: boolean) => void }) {
  const [data, setData] = useState<VisitMeds | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [doctorOk, setDoctorOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const api = `/api/health-book/staff/${encodeURIComponent(hn)}/meds`;

  useEffect(() => {
    let alive = true;
    fetch(`${api}?vn=${encodeURIComponent(vn)}`).then(async (r) => {
      const j = await r.json().catch(() => null);
      if (!alive) return;
      if (!r.ok || !j) return setErr(j?.error ?? "โหลดรายการยาไม่สำเร็จ");
      setData(j); setLines((j as VisitMeds).meds.map(lineOf));
    }).catch(() => alive && setErr("โหลดรายการยาไม่สำเร็จ"));
    return () => { alive = false; };
  }, [api, vn]);

  const changed = useMemo(() => lines.filter((l) => (l.pick !== "ehp" && kindOf(l)) || l.pick), [lines]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy && !changed.length) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose, changed.length]);

  const up = (key: string, patch: Partial<Line>) => setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const setQty = (l: Line, qty: string) => { const d = l.plan.auto ? daysFor(qty, l.unit, l.plan) : null; up(l.key, { qty, plan: d ? { ...l.plan, days: d } : l.plan }); };
  const step = (l: Line, by: number) => setQty(l, String(Math.min(9999, Math.max(1, (num(l.qty) || 0) + by))));
  const choose = (d: DrugHit) => {
    if (lines.some((l) => !l.removed && l.icode === d.icode)) { setErr(`${d.name} มีใน visit นี้แล้ว`); return; }
    setErr(null);
    const cur = lines.find((l) => l.key === find);
    // วิธีใช้ของยาใหม่: ใช้วิธีใช้ตั้งต้นของยานั้น ไม่เอาของยาเดิมมาใช้
    const base = d.plan ?? guessPlan(null, d.unit);
    const qty = cur?.qty ?? "";
    const p = formPlan(base, null, true);
    const plan = { ...p, days: daysFor(qty, d.unit, p) ?? "" };
    if (cur) up(cur.key, { icode: d.icode, name: d.name, unit: d.unit, plan });
    const key = cur?.key ?? `new-${d.icode}`;
    if (!cur) setLines((x) => [...x.filter((l) => l.key !== key), { key, was: null, icode: d.icode, name: d.name, unit: d.unit, qty, plan, removed: false, pick: null }]);
    setFind(null);
    setOpen(d.plan ? null : key);
  };

  const live = lines.filter((l) => !l.removed && l.pick !== "ehp");
  const needDoctor = live.some((l) => ["add", "swap"].includes(kindOf(l)));
  const noQty = changed.some((l) => !l.removed && l.pick !== "ehp" && kindOf(l) && !((num(l.qty) ?? 0) > 0) && !(l.was && l.was.qty == null && kindOf(l) === "use"));
  const noTime = changed.some((l) => !l.removed && l.pick !== "ehp" && kindOf(l) && !l.plan.prn && !l.plan.times.length);
  const undecided = lines.filter((l) => l.was?.diff && !l.pick && !kindOf(l)).length;
  const stop = noQty ? "ใส่จำนวนยาให้ครบ" : noTime ? "กำหนดวิธีใช้ให้ครบ" : needDoctor && !doctorOk ? "ติ๊กยืนยันกับแพทย์แล้ว" : "";
  const canSave = !!changed.length && !stop && !busy;
  // ฉลากที่ต้องพิมพ์: เคยพิมพ์แล้ว = เฉพาะตัวที่แก้ · ยังไม่เคย = ทั้ง visit
  const labels = data?.printed
    ? changed.filter((l) => (l.pick === "ehp" ? l.was?.diff?.kind !== "gone" : !l.removed && !!kindOf(l) && !(kindOf(l) === "use" && l.was && useOf(l.plan) === useOf(l.was.plan) && l.plan.note.trim() === l.was.plan.note.trim()))).length
    : live.length;

  async function save(print: boolean) {
    if (!canSave) return;
    setBusy(true); setErr(null);
    const items = changed.map((l) => {
      if (l.pick === "ehp") return { op: "ehp", id: l.was!.id };
      const k = kindOf(l);
      if (!k) return { op: "keep", id: l.was!.id };
      if (k === "remove") return { op: "remove", id: l.was!.id };
      return { op: k === "add" ? "add" : "set", ...(l.was ? { id: l.was.id } : {}), icode: l.icode, qty: num(l.qty), ...planBody(l.plan) };
    });
    const r = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ vn, items, doctorOk }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (!r?.ok) { setErr(j?.error ?? "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง"); return; }
    onSaved(print);
  }

  return (
    <div className="drawer-overlay" onClick={() => !busy && !changed.length && onClose()}>
      <aside className="drawer lbl-drawer med-edit" role="dialog" aria-modal="true" aria-label="แก้ยาที่จ่าย" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <div style={{ minWidth: 0 }}><h2>แก้ยาที่จ่าย</h2>
            <div className="muted small one">{name}{data ? ` · visit ${dmy(data.date)}${data.printed ? ` · พิมพ์แล้ว ${data.printed} ครั้ง` : ""}` : ""}</div></div>
          <button type="button" className="icon-btn" aria-label="ปิด" onClick={onClose} disabled={busy}><Icon name="x" /></button>
        </header>
        <div className="drawer-body me-body">
          {!data ? <p className={err ? "error" : "muted"}>{err ?? "กำลังโหลด…"}</p> : (
            <>
              {lines.map((l) => {
                const k = l.pick === "ehp" ? "" : kindOf(l), diff = l.was?.diff ?? null;
                const tag = l.pick === "ehp" ? "ใช้ตาม EHP" : k === "remove" ? "เอาออก" : k === "add" ? "เพิ่มใหม่" : k === "swap" ? "เปลี่ยนยา" : k === "qty" ? `${l.was?.qty ?? "–"} → ${l.qty || "–"}` : k === "use" ? "แก้วิธีใช้" : l.pick === "keep" ? "คงที่แก้ไว้" : "";
                const end = endDateOf(l.was?.start ?? data.date, l.plan.days ? Number(l.plan.days) : null);
                const off = l.removed || l.pick === "ehp";
                return (
                  <div key={l.key} className={`me-item ${k === "remove" ? "gone" : k || l.pick ? "on" : diff ? "ask" : ""}`}>
                    <div className="me-top">
                      <b className={`one ${l.removed ? "cut" : ""}`} title={l.name}>{l.name}</b>
                      {tag && <span className={`lab-chip ${k === "remove" ? "bad" : "wait"}`}>{tag}</span>}
                      {k === "remove" && <button type="button" className="link-btn small" onClick={() => up(l.key, { removed: false })}>นำกลับ</button>}
                    </div>
                    {diff && (
                      <div className="me-ehp">
                        <span className="small">{diff.kind === "gone" ? "EHP เอายานี้ออกแล้ว" : `EHP ตอนนี้: ${[l.was?.ehpUse, diff.now?.qty != null ? `${diff.now.qty}${diff.now.unit ? ` ${diff.now.unit}` : ""}` : null].filter(Boolean).join(" · ")}`}</span>
                        <div className="segmented" role="group" aria-label="เลือกค่าที่ใช้">
                          <button type="button" className={l.pick === "ehp" ? "on" : ""} aria-pressed={l.pick === "ehp"} onClick={() => { up(l.key, { ...lineOf(l.was!), pick: "ehp" }); setOpen(null); }}>ใช้ตาม EHP</button>
                          <button type="button" className={l.pick === "keep" ? "on" : ""} aria-pressed={l.pick === "keep"} onClick={() => up(l.key, { pick: "keep" })}>คงที่แก้ไว้</button>
                        </div>
                      </div>
                    )}
                    {!off && (
                      <>
                        <div className="muted small">{useOf(l.plan) || "ยังไม่ได้กำหนดวิธีใช้"}{l.plan.note ? ` · ${l.plan.note}` : ""}{end ? ` · ถึง ${dmy(end)}` : ""}</div>
                        <div className="me-ctl">
                          <div className="me-step">
                            <button type="button" aria-label={`ลดจำนวน ${l.name}`} onClick={() => step(l, -1)} disabled={busy || (num(l.qty) ?? 0) <= 1}>−</button>
                            <input inputMode="decimal" aria-label={`จำนวน ${l.name}`} value={l.qty} disabled={busy} onChange={(e) => { const q = e.target.value.replace(/[^\d.]/g, "").slice(0, 7); if (/^\d*\.?\d{0,2}$/.test(q)) setQty(l, q); }} />
                            <button type="button" aria-label={`เพิ่มจำนวน ${l.name}`} onClick={() => step(l, 1)} disabled={busy}>+</button>
                          </div>
                          <span className="small me-unit one">{l.unit ?? ""}</span>
                          {l.was && <button type="button" className="link-btn" disabled={busy} onClick={() => { if (k === "swap") up(l.key, lineOf(l.was!)); else setFind(find === l.key ? null : l.key); }}>{k === "swap" ? "ใช้ยาเดิม" : "เปลี่ยนยา"}</button>}
                          <button type="button" className="link-btn" aria-expanded={open === l.key} disabled={busy} onClick={() => setOpen(open === l.key ? null : l.key)}>วิธีใช้</button>
                          <button type="button" className="link-btn me-del" disabled={busy} onClick={() => { setOpen(null); setFind(null); if (l.was) up(l.key, { ...lineOf(l.was), removed: true }); else setLines((cur) => cur.filter((x) => x.key !== l.key)); }}>เอาออก</button>
                        </div>
                        {find === l.key && <DrugSearch api={api} label="เปลี่ยนเป็นยาอะไร พิมพ์ชื่อยา" onPick={choose} />}
                        {open === l.key && <div className="me-plan"><PlanFields plan={l.plan} onPlan={(plan) => up(l.key, { plan })} qty={num(l.qty)} unit={l.unit} start={l.was?.start ?? data.date} /></div>}
                      </>
                    )}
                  </div>
                );
              })}
              {find === "add" && <DrugSearch api={api} label="พิมพ์ชื่อยาที่จะเพิ่ม" onPick={choose} />}
              <button type="button" className="btn ghost me-add" disabled={busy} onClick={() => setFind(find === "add" ? null : "add")}>+ เพิ่มยา</button>
              {data.history.length > 0 && (
                <div className="me-hist"><h3>ประวัติ</h3>
                  {data.history.map((h, i) => <div key={i} className="muted small">{dmy(bkk(h.at))} {hm(h.at)} {h.text}</div>)}</div>
              )}
            </>
          )}
        </div>
        {data && (
          <footer className="me-foot">
            {changed.some((l) => l.pick !== "ehp" && ["qty", "swap", "add", "remove"].includes(kindOf(l))) && <div className="me-warn">แก้ใน EHP ด้วยภายในวันนี้ ไม่งั้นใบเสร็จและสต็อกจะไม่ตรง</div>}
            {needDoctor && <label className="lbl-chk"><input type="checkbox" checked={doctorOk} onChange={(e) => setDoctorOk(e.target.checked)} />ยืนยันกับแพทย์แล้ว</label>}
            {err ? <p className="error small">{err}</p> : changed.length && stop ? <p className="muted small">{stop}</p> : undecided ? <p className="muted small">EHP เปลี่ยน {undecided} รายการ เลือกว่าจะใช้ค่าไหน</p> : null}
            <div className="me-btns">
              <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>ยกเลิก</button>
              <button type="button" className="btn ghost" disabled={!canSave} onClick={() => save(false)}>บันทึก</button>
              <button type="button" className="btn primary" disabled={!canSave || !labels} onClick={() => save(true)}>{busy ? "กำลังบันทึก…" : `บันทึก + พิมพ์${data.printed ? "ใหม่" : ""}${labels ? ` ${labels} ดวง` : ""}`}</button>
            </div>
          </footer>
        )}
      </aside>
    </div>
  );
}

function DrugSearch({ api, label, onPick }: { api: string; label: string; onPick: (d: DrugHit) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<DrugHit[] | null>(null);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setHits(null); return; }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`${api}?q=${encodeURIComponent(t)}`, { signal: ctrl.signal }).then((r) => (r.ok ? r.json() : null)).then((j) => setHits(j?.drugs ?? [])).catch(() => {});
    }, 250);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [q, api]);
  return (
    <div className="me-find">
      <input autoFocus value={q} placeholder={label} aria-label={label} maxLength={40} onChange={(e) => setQ(e.target.value)} />
      {hits?.map((d) => <button key={d.icode} type="button" onClick={() => onPick(d)}><span className="one">{d.name}</span><span className="muted small">{d.unit ?? ""}</span></button>)}
      {hits && !hits.length && <div className="muted small">ไม่พบยานี้ในรายการที่คลินิกเคยจ่าย</div>}
    </div>
  );
}
