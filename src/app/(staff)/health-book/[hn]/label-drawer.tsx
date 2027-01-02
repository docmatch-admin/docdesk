"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../icons";
import { dmy } from "@/lib/date-format";
import {
  LABEL_LIMITS, labelMissing, labelView, normalizeExp, validExp,
  type DrugLabelInfo, type LabelLang, type LabelTextField, type LabelView,
} from "@/lib/drug-label-rules";
import { Pill } from "@/components/pill";
import { LOOK_COLORS, LOOK_SHAPES, lookText, unitKind, type DrugLook, type LookColor } from "@/lib/drug-look-rules";
import { pillShape } from "@/lib/home-looks-rules";
import type { LabelSheet } from "@/lib/drug-label-store";

/** รอ AI ร่างฉลากต่อยาสูงสุด 10 วินาที · เกินหรือไม่สำเร็จ = ช่องว่างให้เจ้าหน้าที่กรอกเอง */
const DRAFT_WAIT_MS = 10_000;

/** สติกเกอร์ 80 × 50 มม. แนวนอน ไม่มีขอบ · ใส่ตอนพิมพ์ฉลากเท่านั้น (ไม่ไปทับขนาดหน้าใบเสร็จ/ใบนัด) */
const PRINT_CSS = "@page { size: 80mm 50mm; margin: 0; } @media print { html, body { width: 80mm; margin: 0 !important; padding: 0 !important; background: #fff !important; } }";

/** จุดที่เปิด: ทั้ง visit หรือยาที่เลือกจาก "ยาในสมุด" */
export type LabelSource = { vn: string } | { ids: string[] };

type Fields = Pick<DrugLabelInfo, LabelTextField>;
const pickFields = (i: DrugLabelInfo | null): Fields => ({
  thName: i?.thName ?? "", formTh: i?.formTh ?? "", formEn: i?.formEn ?? "", indTh: i?.indTh ?? "", indEn: i?.indEn ?? "", warnTh: i?.warnTh ?? "", warnEn: i?.warnEn ?? "",
});
const sameFields = (a: Fields, b: Fields) => (Object.keys(a) as LabelTextField[]).every((k) => a[k].trim() === b[k].trim());

/** รูปยาในสมุดคนไข้: เทียบกับเม็ดจริงในมือ เลือกรูปและสีแล้วบันทึกเอง · มีผลกับยาที่จ่ายตั้งแต่วันนี้ของ visit */
function LookPicker({ look, capsule, busy, onSave }: { look: DrugLook | null; capsule: boolean; busy: boolean; onSave: (l: DrugLook | null) => void }) {
  const [shape, setShape] = useState(look?.shape ?? (capsule ? "capsule" : "round"));
  // แคปซูล: เลือกครึ่งไหนก่อนก็ได้ · เลือกครึ่งเดียว = ยังไม่บันทึก จนครบ 2 ครึ่ง (คนไข้จะไม่เห็นสีที่เลือกค้างไว้)
  const [half, setHalf] = useState<{ c1?: LookColor; c2?: LookColor }>({});
  const [line, setLine] = useState(!!look?.scored);
  useEffect(() => { setHalf({}); if (look) { setShape(look.shape); setLine(!!look.scored); } }, [look]);
  const scored = line ? { scored: true as const } : {};
  const cap = shape === "capsule", colors = Object.entries(LOOK_COLORS) as [LookColor, readonly [string, string]][];
  const c1 = half.c1 ?? look?.c1 ?? null, c2 = half.c2 ?? look?.c2 ?? look?.c1 ?? null;
  const pick = (v: { c1?: LookColor; c2?: LookColor }) => {
    const a = v.c1 ?? c1, b = v.c2 ?? c2;
    if (!cap) return onSave({ shape, c1: v.c1!, c2: null, ...scored });
    if (a && b) onSave({ shape, c1: a, c2: b }); else setHalf(v);
  };
  const row = (label: string, on: LookColor | null, set: (c: LookColor) => void) => (
    <div className="lk-colors" role="group" aria-label={label}>
      {colors.map(([k, [name, hex]]) => <button key={k} type="button" title={name} aria-label={name} aria-pressed={on === k} className={on === k ? "on" : ""} style={{ background: hex }} disabled={busy} onClick={() => set(k)} />)}
    </div>
  );
  return (
    <div className="lk">
      <div className="lk-shapes" role="group" aria-label="รูปยา">
        {LOOK_SHAPES.map((x) => <button key={x.key} type="button" aria-pressed={shape === x.key} className={shape === x.key ? "on" : ""} disabled={busy} onClick={() => { setShape(x.key); if (look) onSave({ shape: x.key, c1: look.c1, c2: look.c2, ...scored }); }}>{x.label}</button>)}
      </div>
      {cap && <span className="small">ครึ่งซ้าย</span>}
      {row(cap ? "สีครึ่งซ้าย" : "สี", cap ? c1 : look?.c1 ?? null, (c) => pick({ c1: c }))}
      {cap && <><span className="small">ครึ่งขวา</span>{row("สีครึ่งขวา", c2, (c) => pick({ c2: c }))}</>}
      {!cap && <label className="lbl-chk"><input type="checkbox" checked={line} disabled={busy} onChange={(e) => { setLine(e.target.checked); if (look) onSave({ shape: look.shape, c1: look.c1, c2: look.c2, ...(e.target.checked ? { scored: true as const } : {}) }); }} />เม็ดจริงมีขีดกลาง</label>}
      <div className="lk-now muted small">
        <Pill kind={cap ? "capsule" : "tablet"} look={look} size={40} />
        <span>{half.c1 ? "เลือกครึ่งขวาต่อ (สีเดียวทั้งเม็ดเลือกสีเดิมซ้ำ)" : half.c2 ? "เลือกครึ่งซ้ายต่อ (สีเดียวทั้งเม็ดเลือกสีเดิมซ้ำ)" : look ? lookText(look) : "ยังไม่ได้ตั้ง คนไข้เห็นเป็นสีกลาง"}</span>
      </div>
    </div>
  );
}

/** ฉลาก 80 × 50 มม. 1 ดวง (พรีวิวและที่พิมพ์ใช้ตัวเดียวกัน) */
export function RxLabel({ v }: { v: LabelView }) {
  return (
    <div className="rl" lang={v.lang}>
      <div className="rl-row rl-top"><b>{v.clinic}</b><span>{v.phone}</span></div>
      <div className="rl-addr">{v.address}</div>
      <div className="rl-row"><b className="rl-pt">{v.patient}</b><span>{v.hnDate}</span></div>
      <hr className="rl-hr" />
      <div className="rl-row"><b className="rl-drug">{v.drug}</b><b className="rl-qty">{v.qty}</b></div>
      <div className="rl-row"><span>{v.formLine}</span><span>{v.expText}</span></div>
      <div className="rl-how">{v.how}</div>
      {v.when && <div className="rl-how">{v.when}</div>}
      {v.note && <div className="rl-note">{v.note}</div>}
      <div className="rl-row"><span><b>{v.indLabel}</b> {v.ind}</span></div>
      <div className="rl-warn"><b>{v.warnLabel}</b> {v.warn}</div>
    </div>
  );
}

/**
 * พิมพ์ฉลากยา (drawer ขวา): เลือกยา · ตรวจ/ยืนยันข้อมูลที่ AI ร่าง · ยาแบ่งบรรจุใส่ EXP · พรีวิวขนาดจริง · พิมพ์ 1 ยา = 1 ดวง
 * พิมพ์ได้เมื่อยาที่เลือกครบทุกข้อตามประกาศ สธ. 2565 และไม่มีข้อมูลที่ยังไม่บันทึก
 */
export function LabelDrawer({ hn, source, onClose, onPrinted }: { hn: string; source: LabelSource; onClose: () => void; onPrinted?: () => void }) {
  const [sheet, setSheet] = useState<LabelSheet | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [lang, setLang] = useState<LabelLang>("th");
  const [infos, setInfos] = useState<Record<string, DrugLabelInfo | null>>({});
  const [drafts, setDrafts] = useState<Record<string, Fields>>({});
  const [exps, setExps] = useState<Record<string, string>>({});
  const [noteEn, setNoteEn] = useState<Record<string, string>>({});
  const [off, setOff] = useState<Set<string>>(new Set());
  const [openIc, setOpenIc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  /** รหัสยาที่ AI กำลังร่าง (ยาละ 1 request พร้อมกัน) */
  const [drafting, setDrafting] = useState<Set<string>>(new Set());

  const query = "vn" in source ? `vn=${encodeURIComponent(source.vn)}` : `ids=${source.ids.map(encodeURIComponent).join(",")}`;
  useEffect(() => {
    let alive = true;
    fetch(`/api/health-book/staff/${encodeURIComponent(hn)}/labels?${query}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!alive) return;
      if (!r.ok) return setLoadErr(j.error ?? "โหลดข้อมูลฉลากไม่สำเร็จ");
      const s = j as LabelSheet;
      const inf: Record<string, DrugLabelInfo | null> = {};
      const ex: Record<string, string> = {};
      // EXP: จากระบบจัดซื้อยา (ล็อตที่จ่ายตาม FEFO) ก่อน · ไม่มีแล้วเป็นยาแบ่งบรรจุ ใช้ค่าที่ใส่ครั้งล่าสุด
      for (const it of s.items) if (it.med.icode) {
        inf[it.med.icode] = it.info;
        const e = it.stock?.expiry ?? (it.info?.repack ? it.info.lastExp : null);
        if (e) ex[it.med.icode] = e;
      }
      const wait = [...new Set(s.items.filter((it) => it.status === "drafting" && it.med.icode).map((it) => it.med.icode!))];
      // แก้ยาหลังพิมพ์: เลือกไว้เฉพาะฉลากที่ต้องพิมพ์ใหม่ (ติ๊กตัวอื่นเพิ่มได้)
      if ("vn" in source && s.items.some((it) => it.relabel)) setOff(new Set(s.items.filter((it) => !it.relabel).map((it) => it.med.id)));
      setSheet(s); setLang(s.lang); setInfos(inf); setExps(ex); setDrafting(new Set(wait));
      setDrafts(Object.fromEntries(Object.entries(inf).map(([k, v]) => [k, pickFields(v)])));
      setOpenIc(s.items.find((it) => it.med.icode && (it.relabel || !s.items.some((x) => x.relabel)) && !wait.includes(it.med.icode) && labelMissing(inf[it.med.icode], s.lang, ex[it.med.icode] ?? "").length)?.med.icode ?? null);
      // ยาที่ยังไม่มีข้อมูลฉลาก: ร่างทีละยาพร้อมกัน เสร็จแถวไหนเติมแถวนั้น (ยังไม่ยืนยัน) · ยาอื่นยืนยันได้ระหว่างรอ
      for (const ic of wait) {
        fetch(`/api/health-book/staff/${encodeURIComponent(hn)}/labels`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "draft", icode: ic }), signal: AbortSignal.timeout(DRAFT_WAIT_MS),
        }).then(async (r) => (r.ok ? ((await r.json()) as { info: DrugLabelInfo }).info : null)).catch(() => null).then((info) => {
          if (!alive) return;
          setDrafting((cur) => { const n = new Set(cur); n.delete(ic); return n; });
          // ร่างไม่ได้: ช่องว่าง (รูปแบบยาจากหน่วยถ้ามี) ให้เจ้าหน้าที่กรอกเอง
          setInfos((cur) => ({ ...cur, [ic]: info }));
          setDrafts((cur) => ({ ...cur, [ic]: pickFields(info) }));
          setOpenIc((cur) => cur ?? ic);
        });
      }
    }).catch(() => alive && setLoadErr("โหลดข้อมูลฉลากไม่สำเร็จ"));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hn, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const items = sheet?.items ?? [];
  const chosen = items.filter((it) => !off.has(it.med.id) && it.med.icode);
  const dirty = (ic: string) => !sameFields(drafts[ic] ?? pickFields(null), pickFields(infos[ic] ?? null));
  const missingOf = (ic: string) => labelMissing(infos[ic] ?? null, lang, exps[ic] ?? "");
  const views = useMemo(() => (sheet ? chosen.map((it) => ({
    id: it.med.id,
    // พรีวิวตามที่กำลังพิมพ์ (ยังไม่บันทึกก็เห็น) · พิมพ์ได้เมื่อบันทึกแล้วเท่านั้น
    v: labelView(it.med, { ...(infos[it.med.icode!] ?? pickInfo(it.med.icode!, it.med.name)), ...(drafts[it.med.icode!] ?? {}) }, { ...sheet.header, date: it.date }, lang, exps[it.med.icode!] ?? "", noteEn[it.med.id] ?? ""),
  })) : []), [sheet, chosen, infos, drafts, lang, exps, noteEn]);

  const waitConfirm = chosen.filter((it) => !infos[it.med.icode!]?.confirmed).length;
  const needExp = chosen.filter((it) => { const e = exps[it.med.icode!] ?? ""; return infos[it.med.icode!]?.repack ? !validExp(e) : !!e.trim() && !validExp(e); }).length;
  const unsaved = [...new Set(chosen.map((it) => it.med.icode!))].filter(dirty).length;
  const otherMissing = chosen.filter((it) => missingOf(it.med.icode!).some((m) => m !== "ยืนยันข้อมูล" && m !== "วันหมดอายุ")).length;
  const remain = [waitConfirm ? `รอยืนยัน ${waitConfirm}` : "", needExp ? `ใส่ EXP ${needExp}` : "", unsaved ? `ยังไม่บันทึก ${unsaved}` : "", otherMissing ? `ข้อมูลไม่ครบ ${otherMissing}` : ""].filter(Boolean).join(" · ");
  const canPrint = !!chosen.length && !remain && !busy;

  async function save(ic: string, confirm: boolean, extra: Record<string, unknown> = {}) {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/health-book/staff/${encodeURIComponent(hn)}/labels`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", icode: ic, confirm, fields: { ...(drafts[ic] ?? {}), ...extra } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error ?? "บันทึกไม่สำเร็จ"); return false; }
      const info = j.info as DrugLabelInfo;
      setInfos((cur) => ({ ...cur, [ic]: info }));
      setDrafts((cur) => ({ ...cur, [ic]: pickFields(info) }));
      return true;
    } catch { setErr("บันทึกไม่สำเร็จ"); return false; } finally { setBusy(false); }
  }
  /** รูปยา: บันทึกทันทีที่เลือก · ไม่เกี่ยวกับการพิมพ์ ไม่ตั้งก็พิมพ์ได้ */
  async function saveLook(ic: string, day: string, look: DrugLook | null) {
    const apply = (l: DrugLook | null) => setSheet((cur) => (cur ? { ...cur, items: cur.items.map((x) => (x.med.icode === ic && x.date >= day ? { ...x, look: l } : x)) } : cur));
    const before = sheet;
    apply(look); setErr(null);
    const r = await fetch(`/api/health-book/staff/${encodeURIComponent(hn)}/labels`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "look", icode: ic, day, look }) }).catch(() => null);
    if (!r?.ok) { setSheet(before); setErr("บันทึกรูปยาไม่สำเร็จ ลองใหม่อีกครั้ง"); }
  }
  async function confirmAndNext(ic: string) {
    if (!(await save(ic, true))) return;
    const next = chosen.find((it) => it.med.icode !== ic && missingOf(it.med.icode!).length)?.med.icode ?? null;
    setOpenIc(next);
  }

  function print() {
    if (!canPrint || !sheet) return;
    setPrinting(true);
    const done = () => {
      setPrinting(false);
      const exp: Record<string, string> = {};
      for (const it of chosen) if (infos[it.med.icode!]?.repack && validExp(exps[it.med.icode!])) exp[it.med.icode!] = exps[it.med.icode!]!;
      void fetch(`/api/health-book/staff/${encodeURIComponent(hn)}/labels`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "printed", ids: chosen.map((it) => it.med.id), qtys: Object.fromEntries(chosen.map((it) => [it.med.id, it.med.qty])), vn: "vn" in source ? source.vn : null, lang, exps: exp }),
      }).catch(() => {}).then(() => onPrinted?.());
    };
    // รอฟอนต์และ portal ฉลากพร้อมก่อนเปิดหน้าพิมพ์
    setTimeout(() => (document.fonts?.ready ?? Promise.resolve()).then(() => { window.print(); done(); }), 150);
  }

  const setField = (ic: string, k: LabelTextField, v: string) => setDrafts((cur) => ({ ...cur, [ic]: { ...(cur[ic] ?? pickFields(null)), [k]: v.slice(0, LABEL_LIMITS[k]) } }));
  const field = (ic: string, k: LabelTextField, label: string, area = false) => {
    const v = drafts[ic]?.[k] ?? "";
    return (
      <>
        <span>{label}</span>
        {area
          ? <textarea value={v} maxLength={LABEL_LIMITS[k]} onChange={(e) => setField(ic, k, e.target.value)} aria-label={label} />
          : <input value={v} maxLength={LABEL_LIMITS[k]} onChange={(e) => setField(ic, k, e.target.value)} aria-label={label} />}
      </>
    );
  };

  return (
    <div className="drawer-overlay" onClick={() => !busy && onClose()}>
      <aside className="drawer lbl-drawer" role="dialog" aria-modal="true" aria-label="พิมพ์ฉลากยา" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>พิมพ์ฉลากยา</h2>
          <button type="button" className="icon-btn" aria-label="ปิด" onClick={onClose} disabled={busy}><Icon name="x" /></button>
        </header>
        <div className="drawer-body">
          {!sheet ? <p className={loadErr ? "error" : "muted"}>{loadErr ?? "กำลังเตรียมข้อมูลฉลาก…"}</p> : (
            <>
              <div className="drawer-summary">
                <div className="drawer-name">{sheet.header.patient}</div>
                <div className="muted small">HN {sheet.header.hn}{"vn" in source && items[0] ? ` · จ่ายยา ${dmy(items[0].date)}` : ""}</div>
              </div>
              <div className="lbl-lang">
                <span className="small">ภาษาฉลาก</span>
                <div className="segmented" role="group" aria-label="ภาษาฉลาก">
                  <button type="button" className={lang === "th" ? "on" : ""} onClick={() => setLang("th")}>ไทย</button>
                  <button type="button" className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>English</button>
                </div>
              </div>
              {err && <p className="error small" style={{ margin: 0 }}>{err}</p>}
              <div className="lbl-list">
                {items.map((it) => {
                  const ic = it.med.icode!;
                  const info = infos[ic] ?? null;
                  const on = !off.has(it.med.id);
                  const miss = missingOf(ic);
                  const open = openIc === ic;
                  const busyAi = drafting.has(ic);
                  const chip = busyAi ? ["wait", "AI กำลังร่าง…"] : !info?.confirmed ? ["wait", "AI ร่าง · รอยืนยัน"] : info.repack && !validExp(exps[ic]) ? ["bad", "ใส่วันหมดอายุ"] : miss.length ? ["bad", "ข้อมูลไม่ครบ"] : ["ok", "พร้อมพิมพ์"];
                  return (
                    <div key={it.med.id} className={`lbl-item ${on && (miss.length || dirty(ic)) ? "need" : ""}`}>
                      <label className="lbl-row">
                        <input type="checkbox" checked={on} onChange={() => setOff((cur) => { const s = new Set(cur); if (s.has(it.med.id)) s.delete(it.med.id); else s.add(it.med.id); return s; })} />
                        <span className="one lk-name" title={it.look ? `${it.med.name} · ${lookText(it.look)}` : it.med.name}><Pill kind={pillShape(it.med.name, it.med.dose, unitKind(it.med.unit))} look={it.look} size={26} /><span>{it.med.name}</span></span>
                        <span className={`lab-chip ${chip[0]}`}>{chip[1]}</span>
                      </label>
                      {busyAi ? (
                        <div className="lbl-sum" style={{ cursor: "default" }} aria-live="polite">AI กำลังร่าง…</div>
                      ) : !open ? (
                        <button type="button" className="lbl-sum" onClick={() => setOpenIc(ic)}>{[info?.thName, lang === "en" ? info?.indEn : info?.indTh].filter(Boolean).join(" · ") || "กดเพื่อกรอกข้อมูลฉลาก"}</button>
                      ) : (
                        <div className="lbl-body">
                          {field(ic, "thName", "ชื่อสามัญไทย")}
                          {field(ic, lang === "en" ? "formEn" : "formTh", lang === "en" ? "Form" : "รูปแบบยา")}
                          {field(ic, "indTh", "ข้อบ่งใช้")}
                          {field(ic, "warnTh", "คำเตือน", true)}
                          {lang === "en" && field(ic, "indEn", "Indication")}
                          {lang === "en" && field(ic, "warnEn", "Warning", true)}
                          {lang === "en" && it.med.note && (
                            <><span>Note</span><input value={noteEn[it.med.id] ?? views.find((x) => x.id === it.med.id)?.v.note ?? ""} maxLength={60} onChange={(e) => setNoteEn((cur) => ({ ...cur, [it.med.id]: e.target.value }))} aria-label="Note (English)" /></>
                          )}
                          <span>วันหมดอายุ</span>
                          <div className="lbl-exp">
                            <label className="lbl-chk"><input type="checkbox" checked={!!info?.repack} disabled={busy} onChange={(e) => save(ic, false, { repack: e.target.checked })} />แบ่งบรรจุ</label>
                            <input placeholder={info?.repack ? "วว/ดด/ปป" : "ดูที่แผงยา"} inputMode="numeric" value={exps[ic] ?? ""} aria-label="วันหมดอายุ"
                              className={info?.repack && !validExp(exps[ic]) ? "bad" : exps[ic] && !validExp(exps[ic]) ? "bad" : ""}
                              onChange={(e) => setExps((cur) => ({ ...cur, [ic]: e.target.value.slice(0, 10) }))} onBlur={(e) => setExps((cur) => ({ ...cur, [ic]: normalizeExp(e.target.value) }))} />
                            {it.stock && exps[ic] === it.stock.expiry && <span className="muted small">จากระบบยา{it.stock.lotNo ? ` · ล็อต ${it.stock.lotNo}` : ""}</span>}
                          </div>
                          {["tablet", "capsule"].includes(pillShape(it.med.name, it.med.dose, unitKind(it.med.unit))) && (
                            <><span>รูปยาจริง</span><LookPicker look={it.look ?? null} capsule={unitKind(it.med.unit) === "capsule"} busy={busy} onSave={(l) => saveLook(ic, it.date, l)} /></>
                          )}
                          <div className="full">
                            {!info?.confirmed
                              ? <button type="button" className="btn primary small" disabled={busy} onClick={() => confirmAndNext(ic)}>ยืนยันข้อมูลยานี้</button>
                              : dirty(ic)
                                ? <button type="button" className="btn primary small" disabled={busy} onClick={() => save(ic, false)}>บันทึก</button>
                                : <button type="button" className="btn ghost small" onClick={() => setOpenIc(null)}>เสร็จ</button>}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="lbl-prev-head"><b className="small">ตัวอย่างฉลาก (ขนาดจริง 80 × 50 มม.)</b></div>
              <div className="lbl-paper">
                {views.length ? views.map((x) => <RxLabel key={x.id} v={x.v} />) : <span className="muted small">ยังไม่ได้เลือกยา</span>}
              </div>
            </>
          )}
        </div>
        <footer className="lbl-foot">
          <span className="muted small">{remain}</span>
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>ยกเลิก</button>
          <button type="button" className="btn primary" disabled={!canPrint} onClick={print}><Icon name="printer" />พิมพ์ {chosen.length} ฉลาก</button>
        </footer>
      </aside>
      {printing && createPortal(<div className="rl-print"><style>{PRINT_CSS}</style>{views.map((x) => <RxLabel key={x.id} v={x.v} />)}</div>, document.body)}
    </div>
  );
}

const pickInfo = (icode: string, name: string): DrugLabelInfo => ({ icode, name, thName: "", formTh: "", formEn: "", indTh: "", indEn: "", warnTh: "", warnEn: "", repack: false, lastExp: null, confirmed: false });
