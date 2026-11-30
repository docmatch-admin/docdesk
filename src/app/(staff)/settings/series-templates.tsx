"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { templateItems } from "@/lib/appointment-rules";
import { SetGroup, SetLine, useSaveUnit } from "./settings-save";

interface TemplateItem { label: string; offset_value: number; offset_unit: "day" | "week" | "month"; from: "first" | "previous" }
interface Template { id?: string; name: string; purpose_id: string | null; items: TemplateItem[]; active: boolean; sort_order: number; vaccine: string | null; code: string | null; note: string | null }

const UNIT_TH = { day: "วัน", week: "สัปดาห์", month: "เดือน" } as const;
const emptyTemplate = (): Template => ({ name: "", purpose_id: null, active: true, sort_order: 0, vaccine: null, code: null, note: null, items: [{ label: "เข็ม 1", offset_value: 0, offset_unit: "day", from: "first" }] });

/** template ชุดนัด (เช่น วัคซีนหลายเข็ม) แอดมิน/แพทย์สร้างเอง รายการแรกนับจากวันที่ทำนัด · บันทึกด้วยปุ่ม "บันทึกการตั้งค่า" ของหน้า */
export function SeriesTemplates() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [rows, setRows] = useState<Template[]>([]);
  const [purposes, setPurposes] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditingRaw] = useState<Template | null>(null);
  // ค่าตอนเริ่มแก้ เทียบหา "ยังไม่บันทึก"
  const [origin, setOrigin] = useState("");
  const setEditing = (t: Template | null | ((t: Template | null) => Template | null)) => setEditingRaw(t);
  const startEdit = (t: Template) => { setEditingRaw(t); setOrigin(JSON.stringify(t)); };
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [{ data: t }, { data: p }] = await Promise.all([
      sb.from("appointment_series_templates").select("id, name, purpose_id, items, active, sort_order, vaccine, code, note").order("sort_order"),
      sb.from("appointment_purposes").select("id, name").eq("active", true).order("sort_order"),
    ]);
    // items ที่เป็นข้อความ JSON (ข้อมูลเสีย) แปลงกลับก่อนแสดง/แก้
    setRows(((t ?? []) as Template[]).map((r) => ({ ...r, items: templateItems(r.items) })));
    setPurposes((p ?? []) as { id: string; name: string }[]);
  }, [sb]);
  useEffect(() => { load(); }, [load]);

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 3000); };

  const dirty = editing !== null && JSON.stringify(editing) !== origin;
  async function save(): Promise<string | null> {
    if (!editing) return null;
    if (!editing.name.trim()) { flash("ตั้งชื่อ template"); return "ตั้งชื่อ template"; }
    if (editing.items.length < 2) { flash("ชุดนัดต้องมีอย่างน้อย 2 นัด"); return "ชุดนัดต้องมีอย่างน้อย 2 นัด"; }
    const body = {
      name: editing.name.trim(), purpose_id: editing.purpose_id || null, active: editing.active, updated_at: new Date().toISOString(),
      vaccine: editing.vaccine?.trim() || null, code: editing.code?.trim() || null, note: editing.note?.trim() || null,
      items: editing.items.map((it, i) => ({ ...it, label: it.label.trim() || `เข็ม ${i + 1}`, offset_value: i === 0 ? 0 : Math.max(0, Math.floor(Number(it.offset_value) || 0)), ...(i === 0 ? { from: "first" as const } : {}) })),
    };
    const { error } = editing.id
      ? await sb.from("appointment_series_templates").update(body).eq("id", editing.id)
      : await sb.from("appointment_series_templates").insert({ ...body, sort_order: (rows.at(-1)?.sort_order ?? 0) + 10 });
    if (error) { flash(`บันทึกไม่สำเร็จ: ${error.message}`); return error.message; }
    setEditing(null);
    flash("บันทึกแล้ว ✓");
    load();
    return null;
  }
  useSaveUnit("series-templates", "Template ชุดนัด", "appointments", dirty, save);

  async function remove(id: string) {
    await sb.from("appointment_series_templates").delete().eq("id", id);
    load();
  }

  const setItem = (i: number, patch: Partial<TemplateItem>) =>
    setEditing((t) => (t ? { ...t, items: t.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) } : t));

  const editor = editing ? (
    <div className="template-editor">
      <div className="row">
        <input aria-label="ชื่อ template" placeholder="ชื่อ เช่น วัคซีน 3 เข็ม" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} style={{ flex: 1, width: "auto" }} />
        <select aria-label="เหตุผลนัด" value={editing.purpose_id ?? ""} onChange={(e) => setEditing({ ...editing, purpose_id: e.target.value || null })} style={{ width: "auto" }}>
          <option value="">— เหตุผลนัด —</option>
          {purposes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <label className="raw small"><input type="checkbox" checked={editing.active} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} /> ใช้</label>
      </div>
      <div className="row">
        <input aria-label="วัคซีน" placeholder="วัคซีน เช่น พิษสุนัขบ้า (เว้นว่าง = template ทั่วไป)" value={editing.vaccine ?? ""} onChange={(e) => setEditing({ ...editing, vaccine: e.target.value })} style={{ flex: 1, width: "auto" }} />
        <input aria-label="ตัวย่อสูตร" placeholder="ตัวย่อสูตร เช่น IPC" value={editing.code ?? ""} maxLength={30} onChange={(e) => setEditing({ ...editing, code: e.target.value })} style={{ width: 150 }} />
      </div>
      <input aria-label="ใช้กับใคร" placeholder="ใช้กับใคร / หมายเหตุ เช่น PEP · ฉีดเข้าผิวหนัง 2 จุด วันที่ 0, 3, 7" value={editing.note ?? ""} maxLength={120} onChange={(e) => setEditing({ ...editing, note: e.target.value })} />
      {editing.items.map((it, i) => (
        <div key={i} className="preset-row">
          <input aria-label={`ชื่อนัดที่ ${i + 1}`} value={it.label} onChange={(e) => setItem(i, { label: e.target.value })} style={{ width: 110 }} />
          {i === 0 ? <span className="small muted">วันอ้างอิง (วันฉีดเข็ม 1)</span> : (
            <>
              <span className="small muted">+</span>
              <input aria-label="จำนวน" type="number" min={0} className="preset-days" value={it.offset_value} onChange={(e) => setItem(i, { offset_value: Number(e.target.value) })} />
              <select aria-label="หน่วย" value={it.offset_unit} onChange={(e) => setItem(i, { offset_unit: e.target.value as TemplateItem["offset_unit"] })} style={{ width: "auto" }}>
                {(Object.keys(UNIT_TH) as TemplateItem["offset_unit"][]).map((u) => <option key={u} value={u}>{UNIT_TH[u]}</option>)}
              </select>
            </>
          )}
          {i === 0 ? null : (
            <select aria-label="นับจาก" value={it.from} onChange={(e) => setItem(i, { from: e.target.value as TemplateItem["from"] })} style={{ width: "auto" }}>
              <option value="first">นับจากวันฉีดเข็ม 1</option>
              <option value="previous">นับจากนัดก่อนหน้า</option>
            </select>
          )}
          {i > 0 && <button type="button" className="btn ghost small" aria-label={`ลบ ${it.label}`} onClick={() => setEditing({ ...editing, items: editing.items.filter((_, j) => j !== i) })}>✕</button>}
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn ghost small" onClick={() => setEditing({ ...editing, items: [...editing.items, { label: `เข็ม ${editing.items.length + 1}`, offset_value: 1, offset_unit: "month", from: "previous" }] })}>+ เพิ่มนัด</button>
        <button type="button" className="btn primary small" onClick={() => { void save(); }}>บันทึก</button>
      <button type="button" className="btn ghost small" onClick={() => setEditing(null)}>ยกเลิก</button>
      </div>
    </div>
  ) : null;

  return (
    <SetGroup title="Template ชุดนัด" area="seriesTemplates" dirty={dirty} info="เช่น วัคซีนหลายเข็ม — ใส่ทุกเข็มรวมเข็ม 1 (วันอ้างอิง) เข็มถัดไปนับจากวันฉีดเข็ม 1 หรือจากเข็มก่อนหน้า ตอนทำนัดระบบข้ามเข็มที่ฉีดไปแล้วให้ · ระบบใส่ตารางวัคซีนตามแนวทางสากล (WHO/CDC) ไว้ให้เป็นค่าเริ่มต้น ปรับให้ตรงกับที่คลินิกใช้ได้ · วัคซีนเดียวกันหลายสูตร ใส่ชื่อวัคซีนเหมือนกันแล้วตั้งตัวย่อสูตร ตอนทำนัดจะให้ติ๊กเลือกสูตร">
      <SetLine label="ชุดนัด" desc="เช่น วัคซีนหลายเข็ม">
      {msg && <div className="small">{msg}</div>}
      {!editing && <button type="button" className="btn ghost small" onClick={() => startEdit(emptyTemplate())}>+ สร้าง template ชุดนัด</button>}
      {rows.length === 0 && !editing && <div className="muted small">ยังไม่มี template</div>}
      {/* template ใหม่: ช่องแก้อยู่บนสุดของรายการ · แก้ของเดิม: ช่องแก้เปิดแทนที่แถวนั้นเลย ไม่ต้องเลื่อนลง */}
      {editing && !editing.id && editor}
      {rows.map((t) => (
        editing?.id && editing.id === t.id ? <div key={t.id}>{editor}</div> :
        <div key={t.id} className={`preset-row ${t.active ? "" : "off"}`}>
          <b style={{ flex: 1 }}>{t.vaccine ? <>{t.vaccine}{t.code && <span className="muted"> · {t.code}</span>}</> : t.name}{t.note && <span className="muted small"> — {t.note}</span>}</b>
          <span className="muted small">{t.items.map((it, i) => (i === 0 ? it.label : `${it.label} +${it.offset_value} ${UNIT_TH[it.offset_unit]}`)).join(" → ")}</span>
          <button type="button" className="btn ghost small" disabled={!!editing} onClick={() => startEdit(structuredClone(t))}>แก้ไข</button>
          <button type="button" className="btn ghost small danger" disabled={!!editing} onClick={() => t.id && remove(t.id)}>ลบ</button>
        </div>
      ))}
      </SetLine>
    </SetGroup>
  );
}
