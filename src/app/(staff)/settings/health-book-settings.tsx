"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "../icons";
import { SetGroup, SetLine, Switch, useAreaAccess, useSaveUnit } from "./settings-save";
import { DEFAULT_THRESHOLDS, type Thresholds } from "@/lib/health-book-rules";
import { DEFAULT_STALE_DAYS, normalizeCourseList, normalizeStaleDays, normalizeVaccineCodes, type VaccineCode } from "@/lib/health-book-staff-rules";

/**
 * ตั้งค่าสมุดสุขภาพ: เกณฑ์ความดัน/น้ำตาล (ใช้ทั้งสมุดของคนไข้ทาง LINE และหน้าเจ้าหน้าที่) · รหัสยาที่นับเป็นวัคซีน
 * บันทึกด้วยปุ่มบันทึกรวมของหน้าตั้งค่า · agent ดูได้ แก้ได้เฉพาะ admin (API บังคับ)
 */
type LabelClinicForm = { th: string; address: string; addressEn: string };
const EMPTY_CLINIC: LabelClinicForm = { th: "", address: "", addressEn: "" };
const clinicForm = (v: unknown): LabelClinicForm => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  return { th: s(o.th), address: s(o.address), addressEn: s(o.addressEn) };
};

export function HealthBookSettings() {
  const [t, setT] = useState<Thresholds | null>(null);
  const [codes, setCodes] = useState<VaccineCode[]>([]);
  const [base, setBase] = useState<string | null>(null);
  const [icode, setIcode] = useState("");
  const [name, setName] = useState("");
  // ยาที่ต้องรับประทานจนหมด: คำในชื่อยา บรรทัดละ 1
  const [course, setCourse] = useState("");
  // ชื่อคลินิกภาษาไทยบนฉลากยา
  const [clinic, setClinic] = useState<LabelClinicForm>(EMPTY_CLINIC);
  // visit เก่ากว่ากี่วันไม่ต้องบันทึกยา
  const [stale, setStale] = useState(DEFAULT_STALE_DAYS);
  // เตือนกินยาทาง LINE: เปิด/ปิดทั้งคลินิก
  const [remind, setRemind] = useState(false);
  const [info, setInfo] = useState<{ accounts: number; monthly: number; sentToday: number; failedToday: number } | null>(null);
  const canEdit = useAreaAccess("hbThresholds") === "edit";

  useEffect(() => {
    fetch("/api/health-book/settings").then((r) => (r.ok ? r.json() : null)).then((j) => {
      const th = (j?.thresholds ?? DEFAULT_THRESHOLDS) as Thresholds;
      const cs = normalizeVaccineCodes(j?.vaccineCodes);
      const co = normalizeCourseList(j?.completeCourse).join("\n");
      const cl = clinicForm(j?.labelClinic);
      const sd = normalizeStaleDays(j?.staleDays);
      const rm = j?.remindersOn === true;
      setInfo(j?.reminderInfo ?? null);
      setT(th); setCodes(cs); setCourse(co); setClinic(cl); setStale(sd); setRemind(rm); setBase(JSON.stringify({ t: th, cs, co, cl, sd, rm }));
    }).catch(() => { setT(DEFAULT_THRESHOLDS); setBase(JSON.stringify({ t: DEFAULT_THRESHOLDS, cs: [], co: "", cl: EMPTY_CLINIC, sd: DEFAULT_STALE_DAYS, rm: false })); });
  }, []);

  const cur = useMemo(() => JSON.stringify({ t, cs: codes, co: course, cl: clinic, sd: stale, rm: remind }), [t, codes, course, clinic, stale, remind]);
  const dirty = canEdit && base !== null && cur !== base;
  useSaveUnit("health-book", "สมุดสุขภาพ", "healthbook", dirty, async () => {
    const r = await fetch("/api/health-book/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ thresholds: t, vaccineCodes: codes, completeCourse: course.split("\n"), labelClinic: clinic, staleDays: stale, remindersOn: remind }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!r?.ok) return `สมุดสุขภาพ: ${j?.error ?? "บันทึกไม่สำเร็จ"}`;
    const cs = normalizeVaccineCodes(j?.vaccineCodes);
    const co = normalizeCourseList(j?.completeCourse).join("\n");
    const cl = j?.labelClinic ? clinicForm(j.labelClinic) : clinic;
    const sd = j?.staleDays != null ? normalizeStaleDays(j.staleDays) : stale;
    setT(j.thresholds); setCodes(cs); setCourse(co); setClinic(cl); const rm = typeof j?.remindersOn === "boolean" ? j.remindersOn : remind;
    setInfo(j?.reminderInfo ?? info);
    setStale(sd); setRemind(rm); setBase(JSON.stringify({ t: j.thresholds, cs, co, cl, sd, rm }));
    return null;
  });

  if (!t) return <p className="muted small">กำลังโหลด…</p>;
  const field = (label: string, v: number, set: (n: number) => void) => (
    <label className="hb-field">{label}<input inputMode="numeric" value={Number.isFinite(v) ? String(v) : ""} onChange={(e) => set(Number(e.target.value.replace(/\D/g, "").slice(0, 3)))} /></label>
  );
  const bh = (k: keyof Thresholds["bpHome"]) => (n: number) => setT({ ...t, bpHome: { ...t.bpHome, [k]: n } });
  const bc = (k: keyof Thresholds["bpClinic"]) => (n: number) => setT({ ...t, bpClinic: { ...t.bpClinic, [k]: n } });
  const sg = (k: keyof Thresholds["sugar"]) => (n: number) => setT({ ...t, sugar: { ...t.sugar, [k]: n } });
  const add = () => {
    const next = normalizeVaccineCodes([...codes, { icode, name }]);
    if (next.length === codes.length) return;
    setCodes(next); setIcode(""); setName("");
  };

  return (
    <div className="hb-settings">
      <SetGroup title="เตือนกินยาทาง LINE" area="hbThresholds" info="ส่งตามเวลายาที่คนไข้เปิดเตือนเอง มื้อละ 1 ข้อความรวมยาทุกตัว · กดใช้ยาไปแล้วไม่ส่ง · โควตา LINE เหลือน้อยกว่า 10% หยุดส่งเอง เก็บไว้ให้นัดหมายและผลแล็บ">
        <SetLine label="ส่งเตือนกินยา" htmlFor="set-hb-remind" desc={info ? `${remind ? "" : "ถ้าเปิด "}มี ${info.accounts.toLocaleString("th-TH")} บัญชีที่เปิดเตือนไว้ · ใช้ไม่เกินเดือนละประมาณ ${info.monthly.toLocaleString("th-TH")} ข้อความ${info.sentToday || info.failedToday ? ` · วันนี้ส่งแล้ว ${info.sentToday}${info.failedToday ? ` ไม่สำเร็จ ${info.failedToday}` : ""}` : ""}` : undefined}>
          <Switch id="set-hb-remind" checked={remind} disabled={!canEdit} onChange={setRemind} label={remind ? "เปิด" : "ปิด"} />
        </SetLine>
      </SetGroup>
      <SetGroup title="เกณฑ์ความดัน" area="hbThresholds" dirty={dirty} info="ใช้กับสมุดของคนไข้ทาง LINE และหน้าสมุดสุขภาพของเจ้าหน้าที่ · ค่าที่ถึงเกณฑ์ขึ้นสถานะ สูง / สูงมาก ควรพบแพทย์">
        <div className="hb-two">{field("วัดที่บ้าน สูงเมื่อตัวบนถึง", t.bpHome.highSys, bh("highSys"))}{field("หรือตัวล่างถึง", t.bpHome.highDia, bh("highDia"))}</div>
        <div className="hb-two">{field("สูงมาก ควรพบแพทย์ ตัวบนถึง", t.bpHome.veryHighSys, bh("veryHighSys"))}{field("หรือตัวล่างถึง", t.bpHome.veryHighDia, bh("veryHighDia"))}</div>
        <div className="hb-two">{field("ต่ำเมื่อตัวบนน้อยกว่า", t.bpHome.lowSys, bh("lowSys"))}{field("หรือตัวล่างน้อยกว่า", t.bpHome.lowDia, bh("lowDia"))}</div>
        <div className="hb-two">{field("วัดที่คลินิก สูงเมื่อตัวบนถึง", t.bpClinic.highSys, bc("highSys"))}{field("หรือตัวล่างถึง", t.bpClinic.highDia, bc("highDia"))}</div>
      </SetGroup>
      <SetGroup title="เกณฑ์น้ำตาล (mg/dL)" area="hbThresholds">
        <div className="hb-two">{field("ต่ำเมื่อน้อยกว่า", t.sugar.low, sg("low"))}{field("สูงมาก ควรพบแพทย์ ตั้งแต่", t.sugar.veryHigh, sg("veryHigh"))}</div>
        <div className="hb-two">{field("ก่อนอาหาร ไม่เกิน", t.sugar.beforeMax, sg("beforeMax"))}{field("หลังอาหาร ไม่เกิน", t.sugar.afterMax, sg("afterMax"))}</div>
      </SetGroup>
      <SetGroup title="ยาที่นับเป็นวัคซีน" area="hbVaccines" info="รหัสยาใน iService ที่เป็นวัคซีน: ไม่แสดงในรายการบันทึกยา และใช้ดึงวัคซีนเข้าสมุดอัตโนมัติ">
        {codes.length > 0 && (
          <div className="hb-rows">
            {codes.map((c) => (
              <div key={c.icode}>
                <span className="grow"><b>{c.icode}</b> {c.name}</span>
                <button type="button" className="icon-btn" aria-label={`ลบ ${c.icode} ${c.name}`} onClick={() => setCodes(codes.filter((x) => x.icode !== c.icode))}><Icon name="x" size={16} /></button>
              </div>
            ))}
          </div>
        )}
        <form className="hb-actions" style={{ justifyContent: "flex-start", alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); add(); }}>
          <label className="hb-field" style={{ width: 160 }}>รหัสยา<input value={icode} placeholder="1001231" maxLength={20} onChange={(e) => setIcode(e.target.value.trim())} /></label>
          <label className="hb-field" style={{ flex: 1 }}>ชื่อวัคซีน<input value={name} placeholder="พิษสุนัขบ้า (IM)" maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
          <button type="submit" className="btn ghost" disabled={!icode || !name.trim()}>เพิ่มรหัสยา</button>
        </form>
      </SetGroup>
      <SetGroup title="ยาที่ต้องรับประทานจนหมด" area="hbVaccines" info="คำในชื่อยา (ภาษาอังกฤษ) บรรทัดละ 1 เช่น AMOXICILLIN: ใส่คำแนะนำ “รับประทานจนหมด” ให้เอง และคนไข้ขอแก้วิธีกินไม่ได้ ย้ายเวลาเตือนได้อย่างเดียว">
        <label className="hb-field">ชื่อยา<textarea rows={6} value={course} onChange={(e) => setCourse(e.target.value.toUpperCase())} /></label>
      </SetGroup>
      <SetGroup title="บันทึกยาจาก visit" area="hbVaccines" info="visit ที่ยาทุกตัวน่าจะหมดแล้ว (คำนวณจากจำนวนที่จ่ายกับวิธีใช้ที่จำไว้) ไม่ต้องบันทึก · ยาที่คำนวณไม่ได้ใช้จำนวนวันนี้แทน · visit ที่คนไข้ขอวิธีกินยายังต้องบันทึกเสมอ">
        <div className="hb-two">{field("ไม่ต้องบันทึกเมื่อ visit เก่ากว่า (วัน)", stale, setStale)}</div>
      </SetGroup>
      <SetGroup title="ฉลากยา" area="hbVaccines" info="ชื่อและที่อยู่คลินิกบรรทัดบนสุดของฉลากยา · ฉลากภาษาอังกฤษใช้ชื่ออังกฤษและเบอร์โทรจาก ตั้งค่า → นัดหมาย">
        <label className="hb-field">ชื่อคลินิกบนฉลาก<input value={clinic.th} maxLength={60} onChange={(e) => setClinic({ ...clinic, th: e.target.value })} /></label>
        <label className="hb-field">ที่อยู่บนฉลาก<input value={clinic.address} maxLength={70} onChange={(e) => setClinic({ ...clinic, address: e.target.value })} /></label>
        <label className="hb-field">ที่อยู่บนฉลากภาษาอังกฤษ<input value={clinic.addressEn} maxLength={70} onChange={(e) => setClinic({ ...clinic, addressEn: e.target.value })} /></label>
      </SetGroup>
    </div>
  );
}
