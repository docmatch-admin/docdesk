"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { ProviderSelect } from "./provider-select";
import type { ProviderOption } from "@/lib/providers";
import {
  addDays, bangkokToday, daysBetween, DEFAULT_CLINIC_HOURS, DEFAULT_SLOT_ID, defaultSeriesLabel, instructionsForPurpose, isClosedDate, isWithinOpenHours, nextOpenDate, offsetForExactDays,
  offsetFromDays, pastDate, planFromTemplate, relativeDate, bookableSlotsForDate, thaiMediumDate, withAllDay,
  type Appointment, type ClinicSchedule, type DateUnit, type SeriesFrom, type TimeMode,
} from "@/lib/appointment-rules";
import type { ChannelType } from "@/lib/types";
import { MonthCalendar, type DayCounts } from "./month-calendar";
import { TelemedPicker, type OnlineChoice } from "./telemed-picker";

export interface AppointmentDraft {
  hn: string;
  patient_name: string;
  phone: string;
  appoint_date: string;
  time_mode: TimeMode;
  slot_id: string;
  time_start: string;
  purpose_id: string;
  purpose_text: string;
  instructions: string;
  provider: string;
  note: string;
}

export const EMPTY_DRAFT: AppointmentDraft = {
  hn: "", patient_name: "", phone: "", appoint_date: "", time_mode: "slot", slot_id: DEFAULT_SLOT_ID, time_start: "",
  purpose_id: "", purpose_text: "", instructions: "", provider: "", note: "",
};

export const draftOf = (a: Appointment): AppointmentDraft => ({
  hn: a.hn ?? "", patient_name: a.patient_name, phone: a.phone ?? "", appoint_date: a.appoint_date,
  time_mode: a.time_mode, slot_id: a.slot_id ?? DEFAULT_SLOT_ID, time_start: a.time_start.slice(0, 5),
  purpose_id: a.purpose_id ?? "", purpose_text: a.purpose_text ?? "", instructions: a.instructions ?? "",
  provider: a.provider ?? "", note: a.note ?? "",
});

export interface DeliveryResult { sent: boolean; via?: ChannelType; error?: string }
export interface SaveResult { appointment: Appointment; delivery: DeliveryResult | null; moved?: boolean; shifted?: number }

export interface PurposePreset { id: string; name: string; default_days: number | null; reminder_extra_text: string | null }
export interface SeriesTemplate {
  id: string; name: string; purpose_id: string | null;
  /** วัคซีน (จัดกลุ่ม) · ตัวย่อสูตร · ใช้กับใคร — ไม่มี vaccine = template ทั่วไป */
  vaccine?: string | null; code?: string | null; note?: string | null;
  items: { label: string; offset_value: number; offset_unit: DateUnit; from: SeriesFrom }[];
}

interface FormData {
  /** เชื่อมเทเลเมดแล้ว: ทำนัดออนไลน์ได้ */
  telemed?: boolean;
  presets: PurposePreset[];
  purposeHistory: string[];
  providers: ProviderOption[];
  linked: { conversation_id: string; channel: ChannelType | null } | null;
  schedule: ClinicSchedule;
  templates?: SeriesTemplate[];
  /** ชื่อ + เบอร์ของ HN นี้ (iService ฝั่ง server · สำรองจากนัดครั้งก่อน) */
  patient?: { hn: string; full_name: string | null; phone: string | null; phone_source: "iservice" | "patients" | null } | null;
}

const sameHnKey = (a: string, b: string) => {
  const n = (h: string) => (/^\d+$/.test(h.trim()) ? h.trim().replace(/^0+/, "") : h.trim());
  return !!a.trim() && n(a) === n(b);
};
export const PHONE_SOURCE_TEXT = { iservice: "ดึงจาก iService", patients: "จากนัดครั้งก่อน", none: "ไม่พบเบอร์ — กรุณากรอก" } as const;

const CHANNEL_NAME: Record<string, string> = { line: "LINE", facebook: "Facebook", instagram: "Instagram", web: "แชทหน้าเว็บ" };
export const channelName = (c: string | null | undefined) => (c ? CHANNEL_NAME[c] ?? c : "");

/** ข้อความผลการส่งหลังบันทึก */
export function deliveryText(d: DeliveryResult | null | undefined): string {
  if (!d) return "";
  if (d.sent) return `ส่งข้อความนัดทาง ${channelName(d.via)} แล้ว`;
  return d.error ?? "ส่งข้อความไม่สำเร็จ";
}

export const OTHER_PURPOSE = "อื่นๆ";
const monthOf = (date: string) => date.slice(0, 7);
const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return { from: `${month}-01`, to: new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10) };
};

// ---------------------------------------------------------------------------
// เลือกวันด้วยตัวเลข: วัน / สัปดาห์ / เดือน ใช้ได้ทีละช่อง นับจากวันฐาน
// ---------------------------------------------------------------------------
export interface Offset { unit: DateUnit; value: number | "" }
const UNITS: [DateUnit, string][] = [["day", "วัน"], ["week", "สัปดาห์"], ["month", "เดือน"]];

export const offsetDate = (base: string, o: Offset | null) =>
  o && o.value !== "" && base ? relativeDate(base, Number(o.value), o.unit) : null;

export function DateOffsetField({ offset, onOffset, label, ask = "อีกกี่" }: {
  offset: Offset | null; onOffset: (o: Offset | null) => void; label: string;
  /** คำถามของช่อง (aria-label) เช่น "อีกกี่" วัน หรือ "ฉีดมาแล้วกี่" วัน */
  ask?: string;
}) {
  const valueOf = (u: DateUnit) => (offset?.unit === u ? offset.value : "");
  const step = (u: DateUnit, d: number) => {
    const cur = offset?.unit === u && offset.value !== "" ? Number(offset.value) : 0;
    onOffset({ unit: u, value: Math.max(0, Math.min(999, cur + d)) });
  };
  return (
    <div className="offset-fields" role="group" aria-label={label}>
      {UNITS.map(([u, name]) => (
        <div key={u} className={`offset-field ${offset?.unit === u ? "on" : ""}`}>
          <button type="button" className="offset-step" aria-label={`ลด${name}`} onClick={() => step(u, -1)}>−</button>
          <input type="number" inputMode="numeric" min={0} max={999} aria-label={`${ask}${name}`} value={valueOf(u)} placeholder="0"
            onFocus={() => { if (offset?.unit !== u) onOffset({ unit: u, value: "" }); }}
            onChange={(e) => onOffset({ unit: u, value: e.target.value === "" ? "" : Math.max(0, Math.min(999, Math.floor(Number(e.target.value)))) })} />
          <button type="button" className="offset-step" aria-label={`เพิ่ม${name}`} onClick={() => step(u, 1)}>+</button>
          <span className="offset-unit">{name}</span>
        </div>
      ))}
    </div>
  );
}

/** วันที่ที่เลือก ตัวใหญ่ + นัดไว้แล้วกี่ราย + เตือนวันปิด */
function DateSummary({ date, schedule, counts, onMove }: { date: string; schedule: ClinicSchedule; counts: DayCounts; onMove: (d: string) => void }) {
  if (!date) return <div className="appt-date-big muted">ยังไม่ได้เลือกวัน</div>;
  const slots = bookableSlotsForDate(date, schedule);
  const dayCount = counts[date];
  const closed = isClosedDate(date, schedule);
  const reason = schedule.closures[date];
  const next = closed ? nextOpenDate(date, schedule) : null;
  return (
    <>
      <div className="appt-date-big">{thaiMediumDate(date)}</div>
      <div className="appt-count small">
        นัดไว้แล้ว {dayCount?.total ?? 0} ราย
        {dayCount && dayCount.total > 0 && slots.length > 0 && (
          <> ({[...slots.map((s) => `${s.label} ${dayCount.slots[s.slot_id] ?? 0}`), ...(dayCount.slots.exact ? [`ระบุเวลา ${dayCount.slots.exact}`] : [])].join(" · ")})</>
        )}
      </div>
      {closed && (
        <div className="appt-warn" role="alert">
          {reason !== undefined ? `วันหยุดพิเศษ${reason ? `: ${reason}` : ""}` : "คลินิกปิดวันนี้"}
          {next && <button type="button" className="btn ghost small" onClick={() => onMove(next)}>เลื่อนไปวันเปิดถัดไป</button>}
        </div>
      )}
    </>
  );
}

const hhmm = (t: string) => t.slice(0, 5);

/**
 * ปุ่มช่วงเวลาของวันนั้น (ตาม clinic_hours) + ระบุเวลา แสดงตลอด กดครั้งเดียว
 * "ระบุเวลา" กดแล้วจึงแสดงช่องเวลาในบรรทัดเดียวกัน
 */
function TimeChoice({ date, schedule, counts, mode, slotId, timeStart, notice, onChange }: {
  date: string; schedule: ClinicSchedule; counts: DayCounts; mode: TimeMode; slotId: string; timeStart: string;
  /** แจ้งว่าระบบสลับช่วงให้ เพราะวันใหม่ไม่มีช่วงเดิม */
  notice?: string;
  onChange: (p: { time_mode?: TimeMode; slot_id?: string; time_start?: string }) => void;
}) {
  const slots = date ? bookableSlotsForDate(date, schedule) : [];
  const dayCount = date ? counts[date] : undefined;
  return (
    <>
      <div className="appt-slots" role="radiogroup" aria-label="ช่วงเวลานัด">
        {slots.map((s) => (
          <button type="button" role="radio" aria-checked={mode === "slot" && slotId === s.slot_id} key={s.slot_id}
            className={`appt-slot-btn ${mode === "slot" && slotId === s.slot_id ? "on" : ""}`}
            onClick={() => onChange({ time_mode: "slot", slot_id: s.slot_id })}>
            <b>{s.label}</b> <span>{hhmm(s.start)}–{hhmm(s.end)}</span>
            {dayCount?.slots[s.slot_id] ? <span className="appt-chip-count" title="นัดไว้แล้ว">{dayCount.slots[s.slot_id]}</span> : null}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={mode === "exact"} className={`appt-slot-btn ${mode === "exact" ? "on" : ""}`}
          onClick={() => onChange({ time_mode: "exact" })}><b>ระบุเวลา</b></button>
        {mode === "exact" && (
          <input type="time" aria-label="เวลานัด" className="appt-time" autoFocus value={timeStart} onChange={(e) => onChange({ time_start: e.target.value })} />
        )}
      </div>
      {notice && <div className="appt-slot-notice" role="status">{notice}</div>}
    </>
  );
}

/** ช่วงที่เลือกไม่มีในวันนั้น → ช่วงเช้า (หรือช่วงแรกของวัน) พร้อมข้อความแจ้ง */
function fallbackSlot(date: string, schedule: ClinicSchedule, slotId: string): { slot_id: string; notice: string } | null {
  const slots = date ? bookableSlotsForDate(date, schedule) : [];
  if (!slots.length || slots.some((s) => s.slot_id === slotId)) return null;
  const next = slots.find((s) => s.slot_id === DEFAULT_SLOT_ID) ?? slots[0];
  const old = Object.values(schedule.hours).flatMap(withAllDay).find((s) => s.slot_id === slotId)?.label ?? "ช่วงเดิม";
  return { slot_id: next.slot_id, notice: `วันนี้ไม่มี${old} — เปลี่ยนเป็น${next.label}ให้แล้ว` };
}

// ---------------------------------------------------------------------------
// นัดถัดไปในชุด
// ---------------------------------------------------------------------------
interface SeriesBlock {
  key: number;
  label: string;
  from: SeriesFrom;
  offset: Offset | null;
  time_mode: TimeMode;
  slot_id: string;
  time_start: string;
}

let blockKey = 0;
const newBlock = (o: Partial<SeriesBlock> = {}): SeriesBlock => ({
  key: ++blockKey, label: "", from: "previous", offset: null, time_mode: "slot", slot_id: DEFAULT_SLOT_ID, time_start: "", ...o,
});

/** วันของแต่ละบล็อก: นับจากวันฉีดเข็ม 1 หรือนัดก่อนหน้า */
function blockDates(firstAppointment: string, blocks: SeriesBlock[], firstDose: string): string[] {
  const out: string[] = [];
  blocks.forEach((b, i) => {
    const base = b.from === "first" ? firstDose : i === 0 ? firstAppointment : out[i - 1];
    out.push(offsetDate(base, b.offset) ?? "");
  });
  return out;
}

/**
 * ฟอร์มนัดเดียวกันทั้งหน้านัดหมายและกล่องขวาของแชท
 * เลือกวันด้วยตัวเลข วัน/สัปดาห์/เดือน (ทีละช่อง) หรือปฏิทิน ปุ่มเหตุผลนัด ปุ่มช่วงเวลาตามเวลาเปิดคลินิก
 * ทำนัดใหม่เพิ่มนัดถัดไปเป็นชุดได้ (เช่น วัคซีนหลายเข็ม)
 */
export function AppointmentForm({ initial, hisName, lockHn = false, conversationId, bookingId, appointmentId, seriesFollowing = 0, onlineBooked = false, showPatient = true, compact = false, saveLabel, onSaved, onCancel }: {
  initial: AppointmentDraft;
  /** ชื่อที่ได้จาก iService ถ้าไม่ได้แก้ ระบบใช้เป็นชื่อ HIS ตอนผูกแชท */
  hisName?: string;
  /** HN มาจาก iService แก้ไม่ได้ (หน้านัดหมาย) */
  lockHn?: boolean;
  conversationId?: string;
  bookingId?: string;
  /** แก้นัดเดิม */
  appointmentId?: string;
  /** แก้นัดในชุด: จำนวนนัดถัดไปที่ยังเปิดอยู่ (ถามว่าจะเลื่อนตามไหม) */
  seriesFollowing?: number;
  /** แก้นัดออนไลน์: เปลี่ยนวันเวลาไม่ได้ */
  onlineBooked?: boolean;
  showPatient?: boolean;
  compact?: boolean;
  saveLabel?: string;
  onSaved: (r: SaveResult) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<AppointmentDraft>(initial);
  const [offset, setOffset] = useState<Offset | null>(null);
  const [data, setData] = useState<FormData | null>(null);
  const [counts, setCounts] = useState<DayCounts>({});
  const [loadedMonths, setLoadedMonths] = useState<Set<string>>(new Set());
  const [showCalendar, setShowCalendar] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(monthOf(initial.appoint_date || bangkokToday()));
  const [outsideOk, setOutsideOk] = useState(false);
  const [blocks, setBlocks] = useState<SeriesBlock[]>([]);
  // ข้อความแจ้งตอนสลับช่วงเวลาอัตโนมัติ: "main" หรือ key ของบล็อก
  const [slotNotice, setSlotNotice] = useState<Record<string, string>>({});
  // ชุดฉีดหลายเข็ม: วันนี้ฉีดเข็มที่ N นัดแรกคือเข็ม N+1
  const [seriesOn, setSeriesOn] = useState(false);
  const [doseToday, setDoseToday] = useState(1);
  const [firstDoseDate, setFirstDoseDate] = useState("");
  const [firstLabel, setFirstLabel] = useState("");
  // ฉีดเข็ม 1 มาแล้วกี่วัน/สัปดาห์/เดือน (นับย้อนจากวันนี้) หรือเลือกจากปฏิทิน
  const [firstAgo, setFirstAgo] = useState<Offset | null>(null);
  const [firstCal, setFirstCal] = useState<string | null>(null);
  // ปฏิทินของนัดถัดไปในชุด: เปิดได้ทีละบล็อก
  const [blockCal, setBlockCal] = useState<{ key: number; month: string } | null>(null);
  const [templateId, setTemplateId] = useState("");
  // วัคซีนที่เลือก (มีหลายสูตร = ให้ติ๊กเลือกสูตรก่อน)
  const [vaccine, setVaccine] = useState("");
  // นัดออนไลน์: วันเวลามาจากช่องว่างของแพทย์ในเทเลเมด
  const [online, setOnline] = useState(false);
  const [room, setRoom] = useState<OnlineChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const today = bangkokToday();
  const set = (patch: Partial<AppointmentDraft>) => setForm((f) => ({ ...f, ...patch }));
  const creating = !appointmentId;
  // ช่องที่พยาบาลแก้เองแล้ว ห้ามเติมทับเมื่อข้อมูลจาก iService มาถึงทีหลัง
  const touched = useRef({ patient_name: false, phone: false, instructions: false });
  const [phoneNote, setPhoneNote] = useState<{ hn: string; text: string; kind: "iservice" | "patients" | "none" | "loading" } | null>(null);
  const [hisNameNow, setHisNameNow] = useState(hisName ?? "");

  // HN เปลี่ยน → ดูว่ามีแชทแล้วหรือยัง + ชื่อ/เบอร์จาก iService (หน่วงไว้ไม่ให้ยิงทุกตัวอักษร)
  useEffect(() => {
    const hn = form.hn.trim();
    if (hn) setPhoneNote((n) => (n && sameHnKey(n.hn, hn) && n.kind !== "loading" ? n : { hn, text: "กำลังดึงเบอร์จาก iService…", kind: "loading" }));
    else setPhoneNote(null);
    const t = setTimeout(() => {
      const q = new URLSearchParams();
      if (hn) q.set("hn", hn);
      if (initial.provider) q.set("provider", initial.provider);
      fetch(`/api/appointments/form-data${q.size ? `?${q}` : ""}`)
        .then((r) => (r.ok ? r.json() : null)).then((d) => {
          if (!d) return;
          setData(d as FormData);
          applyPatient((d as FormData).patient ?? null, hn);
        }).catch(() => {});
    }, hn ? 300 : 0);
    return () => clearTimeout(t);
  }, [form.hn]);

  /**
   * เติมชื่อ + เบอร์ทันทีที่ได้ผล (ทุกทางเข้าใช้ฟอร์มนี้): เบอร์เติมเมื่อช่องยังว่างและยังไม่ได้แก้เอง
   * ชื่อเติมเฉพาะตอนทำนัดใหม่และยังไม่ได้แก้เอง (แก้ไขนัดเดิมไม่เปลี่ยนชื่อที่บันทึกไว้)
   */
  function applyPatient(p: FormData["patient"], hn: string) {
    if (!hn) return;
    setForm((f) => {
      if (!sameHnKey(f.hn, hn)) return f;
      const next = { ...f };
      if (p?.phone && !touched.current.phone && !f.phone.trim()) next.phone = p.phone;
      if (p?.full_name && creating && !touched.current.patient_name) {
        next.patient_name = p.full_name;
        setHisNameNow(p.full_name);
      }
      return next;
    });
    const kind = p?.phone ? (p.phone_source ?? "none") : "none";
    setPhoneNote({ hn, kind, text: PHONE_SOURCE_TEXT[kind] });
  }

  // ตัวเลขวัน/สัปดาห์/เดือน → วันนัด (นับจากวันนี้ ทันทีที่พิมพ์)
  useEffect(() => {
    const d = offsetDate(today, offset);
    if (d && d !== form.appoint_date) set({ appoint_date: d });
  }, [offset, today]);

  const schedule: ClinicSchedule = data?.schedule ?? { hours: DEFAULT_CLINIC_HOURS, closures: {} };
  const slots = form.appoint_date ? bookableSlotsForDate(form.appoint_date, schedule) : [];
  const seriesMode = creating && (seriesOn || blocks.length > 0 || !!templateId);
  // วันฉีดเข็ม 1: วันนี้ถ้าวันนี้ฉีดเข็ม 1 ไม่งั้นตามที่กรอก (ว่าง = ใช้วันนี้ และเตือนให้ตรวจ)
  const firstDose = doseToday === 1 ? today : firstDoseDate || today;
  const dates = useMemo(() => blockDates(form.appoint_date, blocks, firstDose), [form.appoint_date, blocks, firstDose]);
  const mainLabel = firstLabel || defaultSeriesLabel(doseToday + 1);
  const blockLabel = (b: SeriesBlock, i: number) => b.label || defaultSeriesLabel(doseToday + 2 + i);
  const template = data?.templates?.find((t) => t.id === templateId);
  const usesFirst = blocks.some((b) => b.from === "first") || !!template?.items.slice(doseToday).some((it) => it.from === "first");

  // จำนวนนัดต่อวัน: โหลดทีละเดือน
  const loadMonth = useCallback((month: string) => {
    if (loadedMonths.has(month)) return;
    setLoadedMonths((s) => new Set(s).add(month));
    const { from, to } = monthRange(month);
    fetch(`/api/appointments/day-counts?from=${from}&to=${to}`).then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setCounts((c) => ({ ...c, ...j.counts }))).catch(() => {});
  }, [loadedMonths]);
  useEffect(() => {
    for (const d of [form.appoint_date, ...dates]) if (d) loadMonth(monthOf(d));
  }, [form.appoint_date, dates, loadMonth]);
  useEffect(() => { if (showCalendar) loadMonth(calendarMonth); }, [showCalendar, calendarMonth, loadMonth]);
  useEffect(() => { if (blockCal) loadMonth(blockCal.month); }, [blockCal, loadMonth]);

  // ล้างข้อความแจ้งเดิมก่อน (effect ด้านล่างอาจตั้งใหม่ในรอบเดียวกัน)
  useEffect(() => { setSlotNotice((n) => ({ ...n, main: "" })); }, [form.appoint_date]);
  // เปลี่ยนวันแล้วช่วงเดิมไม่มีในวันนั้น: สลับเป็นช่วงเช้าพร้อมแจ้ง
  useEffect(() => {
    if (form.time_mode !== "slot") return;
    const fb = fallbackSlot(form.appoint_date, schedule, form.slot_id);
    if (!fb) return;
    set({ slot_id: fb.slot_id });
    setSlotNotice((n) => ({ ...n, main: fb.notice }));
  }, [form.appoint_date, form.time_mode, form.slot_id, schedule]);

  // บล็อกในชุดนัด: กติกาเดียวกัน
  useEffect(() => {
    blocks.forEach((b, i) => {
      if (b.time_mode !== "slot") return;
      const fb = fallbackSlot(dates[i], schedule, b.slot_id);
      if (!fb) return;
      setBlocks((bs) => bs.map((x) => (x.key === b.key ? { ...x, slot_id: fb.slot_id } : x)));
      setSlotNotice((n) => ({ ...n, [b.key]: fb.notice }));
    });
  }, [dates, schedule, blocks]);

  useEffect(() => { setOutsideOk(false); }, [form.appoint_date, form.time_start, form.time_mode]);

  const presets = data?.presets ?? [];
  const otherPreset = presets.find((p) => p.name === OTHER_PURPOSE);
  const mainPresets = presets.filter((p) => p !== otherPreset);
  // พิมพ์เหตุผลเอง: เลือก preset "อื่นๆ" หรือข้อความที่ไม่ตรงกับ preset ใด
  const isOther = form.purpose_id
    ? form.purpose_id === otherPreset?.id
    : !!form.purpose_text && !mainPresets.some((p) => p.name === form.purpose_text);
  const [otherOpen, setOtherOpen] = useState(isOther);
  useEffect(() => { if (isOther) setOtherOpen(true); }, [isOther]);

  // เหตุผลที่ไม่ได้กดจากปุ่ม (คำขอจองจากเว็บ / AI รับนัด / พิมพ์เอง): เติมการปฏิบัติตัวจาก preset ที่ชื่อตรงในข้อความ
  // เติมเฉพาะนัดใหม่ และไม่ทับข้อความที่เจ้าหน้าที่พิมพ์หรือลบเอง
  const autoInstructions = useRef("");
  useEffect(() => {
    if (!creating || !data || touched.current.instructions || (form.purpose_id && form.purpose_id !== otherPreset?.id)) return;
    const next = instructionsForPurpose(form.purpose_text, mainPresets) || (form.purpose_id ? otherPreset?.reminder_extra_text ?? "" : "");
    setForm((f) => {
      if (f.instructions.trim() && f.instructions !== autoInstructions.current) return f;
      autoInstructions.current = next;
      return f.instructions === next ? f : { ...f, instructions: next };
    });
  }, [data, form.purpose_text, form.purpose_id]);

  function pickPurpose(p: PurposePreset | null) {
    const previous = presets.find((x) => x.id === form.purpose_id);
    // การปฏิบัติตัวที่ยังเป็นค่าของ preset เดิม (หรือว่าง) เปลี่ยนตาม preset ใหม่ ถ้าแก้เองแล้วไม่ทับ
    const instructionsUntouched = !form.instructions.trim() || form.instructions === (previous?.reminder_extra_text ?? "") || (!touched.current.instructions && form.instructions === autoInstructions.current);
    const fill = (x: PurposePreset | undefined) => (instructionsUntouched ? { instructions: x?.reminder_extra_text ?? "" } : {});
    if (!p || p === otherPreset) {
      setOtherOpen(true);
      set({ purpose_id: otherPreset?.id ?? "", purpose_text: isOther ? form.purpose_text : "", ...fill(otherPreset) });
      return;
    }
    setOtherOpen(false);
    set({ purpose_id: p.id, purpose_text: p.name, ...fill(p) });
    // preset ที่มีจำนวนวัน: ใส่ช่องวัน (หรือเดือนถ้าหาร 30 ลงตัว)
    if (p.default_days) setOffset(offsetFromDays(p.default_days));
  }

  function pickDate(d: string) {
    setOffset(null);
    set({ appoint_date: d });
  }

  /** ใช้ template: ข้ามเข็ม ≤ N แล้วคำนวณวันเข็มที่เหลือ */
  function fillFromTemplate(id: string, n: number, firstDate: string) {
    const t = data?.templates?.find((x) => x.id === id);
    if (!t || !t.items.length) return;
    const plan = planFromTemplate(t.items, n, today, n === 1 ? today : firstDate || null);
    if (!plan.length) { setErr(`template นี้มี ${t.items.length} เข็ม วันนี้ฉีดครบแล้ว`); setBlocks([]); setFirstLabel(""); return; }
    setErr("");
    const [main, ...rest] = plan;
    setFirstLabel(main.label);
    setOffset(null);
    set({ appoint_date: main.date });
    setBlocks(rest.map((p) => newBlock({ label: p.label, from: p.from, offset: { unit: p.unit, value: p.value } })));
  }

  function applyTemplate(id: string) {
    const had = !!templateId;
    setTemplateId(id);
    // เปลี่ยนวัคซีน/สูตร: ทิ้งชื่อนัดแรกของ template เดิมก่อนเสมอ (กันค้าง เช่น "D3" ของพิษสุนัขบ้าไปโผล่ที่ไข้เลือดออก)
    setFirstLabel("");
    // เปลี่ยนวัคซีน/ยกเลิก: ล้างนัดที่ระบบลงจาก template เดิม
    if (!id) { if (had) { setBlocks([]); setFirstLabel(""); } return; }
    setSeriesOn(true);
    fillFromTemplate(id, doseToday, firstDoseDate);
    const preset = presets.find((p) => p.id === data?.templates?.find((t) => t.id === id)?.purpose_id);
    if (preset) pickPurpose(preset);
  }

  // เปลี่ยนเข็มที่ฉีดวันนี้หรือวันฉีดเข็ม 1 แล้วคำนวณจาก template ใหม่
  useEffect(() => { if (templateId) fillFromTemplate(templateId, doseToday, firstDoseDate); }, [doseToday, firstDoseDate]);

  const setBlock = (key: number, patch: Partial<SeriesBlock>) => setBlocks((bs) => bs.map((b) => (b.key === key ? { ...b, ...patch } : b)));
  /** วันฐานของบล็อก: วันฉีดเข็ม 1 หรือนัดก่อนหน้า */
  const blockBase = (b: SeriesBlock, i: number) => (b.from === "first" ? firstDose : i === 0 ? form.appoint_date : dates[i - 1]);
  /** วันที่เลือก (ปฏิทิน / เลื่อนไปวันเปิด) → จำนวนวัน/สัปดาห์ที่คำนวณกลับได้วันเดิม */
  function pickBlockDate(b: SeriesBlock, i: number, d: string) {
    const base = blockBase(b, i);
    if (!base) return;
    const days = daysBetween(base, d);
    if (days < 0) return;
    setBlock(b.key, { offset: offsetForExactDays(days) });
  }
  function setFirstAgoOffset(o: Offset | null) {
    setFirstAgo(o);
    const d = o && o.value !== "" ? pastDate(today, Number(o.value), o.unit) : null;
    setFirstDoseDate(d ?? "");
  }
  function pickFirstDose(d: string) {
    setFirstDoseDate(d);
    setFirstAgo(offsetForExactDays(daysBetween(d, today)));
  }
  const outside = !online && !onlineBooked && form.time_mode === "exact" && !!form.appoint_date && !!form.time_start && !isWithinOpenHours(form.appoint_date, form.time_start, schedule);
  const willSend = !!conversationId || !!data?.linked;
  const moved = !creating && (form.appoint_date !== initial.appoint_date || form.time_mode !== initial.time_mode || form.slot_id !== initial.slot_id || form.time_start !== initial.time_start);

  async function save(e: React.FormEvent | null, shiftFollowing = false) {
    e?.preventDefault();
    // เหตุผลนัดบังคับเลือก (ใช้กรอง/สรุปรายงาน และเติมการปฏิบัติตัว) · "อื่นๆ" ต้องพิมพ์เอง
    if (!form.purpose_text.trim()) return setErr(isOther ? "พิมพ์เหตุผลนัด" : "เลือกเหตุผลนัด");
    if (online && !room) return setErr("เลือกแพทย์ วัน และเวลาปรึกษาออนไลน์");
    if (!online && !form.appoint_date) return setErr("เลือกวันนัด");
    if (!online && form.time_mode === "slot" && !slots.some((s) => s.slot_id === form.slot_id)) return setErr("วันนี้ไม่มีช่วงเวลาที่เลือก — ระบุเวลา หรือเลื่อนไปวันเปิด");
    if (!online && form.time_mode === "exact" && !form.time_start) return setErr("ระบุเวลา");
    if (outside && !outsideOk) return setErr("เวลานี้อยู่นอกเวลาทำการ — ติ๊กยืนยันก่อนบันทึก");
    const missing = blocks.findIndex((_, i) => !dates[i]);
    if (missing >= 0) return setErr(`ใส่จำนวนวัน/สัปดาห์/เดือนของ${blockLabel(blocks[missing], missing)}`);
    // เข็มที่ฉีดแล้ว: วันนี้ (เข็ม N) และเข็ม 1 ถ้ารู้วัน
    const doneDoses = [{ seq: doseToday, date: today }, ...(doseToday > 1 && firstDoseDate ? [{ seq: 1, date: firstDoseDate }] : [])];
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(appointmentId ? `/api/appointments/${appointmentId}` : "/api/appointments", {
        method: appointmentId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          purpose_id: form.purpose_id || null,
          ...(online && room ? { telemed: room } : {}),
          ...(appointmentId ? { shift_following: shiftFollowing } : {
            conversation_id: conversationId, booking_id: bookingId, name_from_his: !!hisNameNow && form.patient_name.trim() === hisNameNow.trim(),
            ...(seriesMode ? {
              series_label: mainLabel,
              series_start_seq: doseToday + 1,
              series_done: doneDoses,
              series_title: template?.name ?? form.purpose_text,
              series_items: blocks.map((b, i) => ({
                label: blockLabel(b, i), appoint_date: dates[i], time_mode: b.time_mode, slot_id: b.slot_id, time_start: b.time_start,
                from: b.from, offset_value: b.offset?.value === "" ? null : b.offset?.value ?? null, offset_unit: b.offset?.unit ?? null,
              })),
            } : {}),
          }),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return setErr(j.error ?? "บันทึกไม่สำเร็จ");
      onSaved(j as SaveResult);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={`appt-form ${compact ? "compact" : ""}`} onSubmit={(e) => save(e)}>
      {showPatient && (
        <div className="appt-grid">
          <label>HN<input value={form.hn} onChange={(e) => set({ hn: e.target.value })} inputMode="numeric" autoComplete="off" readOnly={lockHn} /></label>
          <label className="span2">ชื่อคนไข้<input required value={form.patient_name} onChange={(e) => { touched.current.patient_name = true; set({ patient_name: e.target.value }); }} autoComplete="off" /></label>
          <label>เบอร์โทร<input name="phone" value={form.phone} onChange={(e) => { touched.current.phone = true; set({ phone: e.target.value }); }} inputMode="tel" autoComplete="off" />
            {phoneNote && sameHnKey(phoneNote.hn, form.hn) && (!form.phone.trim() || phoneNote.kind !== "none") && !touched.current.phone && (
              <small className={`appt-phone-note ${phoneNote.kind}`} role="status">{phoneNote.text}</small>
            )}
          </label>
        </div>
      )}

      <fieldset className="appt-field">
        <legend>เหตุผลนัด <span className="req" aria-hidden="true">*</span></legend>
        <div className="appt-chips">
          {mainPresets.map((p) => (
            <button type="button" key={p.id} className={`appt-chip ${form.purpose_id === p.id ? "on" : ""}`} onClick={() => pickPurpose(p)}
              title={p.default_days ? `นัดอีก ${p.default_days} วัน` : undefined}>
              {p.name}{p.default_days ? <span className="appt-chip-hint"> +{p.default_days}ว</span> : null}
            </button>
          ))}
          <button type="button" className={`appt-chip ${otherOpen ? "on" : ""}`} onClick={() => pickPurpose(otherPreset ?? null)}>{OTHER_PURPOSE}</button>
        </div>
        {otherOpen && (
          <input list="appt-purposes" autoFocus={!form.purpose_text} value={form.purpose_text} onChange={(e) => set({ purpose_text: e.target.value })}
            placeholder="พิมพ์เหตุผลนัด" aria-label="เหตุผลนัด (พิมพ์เอง)" autoComplete="off" />
        )}
        <datalist id="appt-purposes">{data?.purposeHistory.map((p) => <option key={p} value={p} />)}</datalist>
      </fieldset>

      {creating && data?.telemed && (
        <fieldset className="appt-field">
          <legend>รูปแบบ</legend>
          <div className="tele-mode" role="radiogroup" aria-label="รูปแบบนัด">
            <button type="button" role="radio" aria-checked={!online} className={`appt-slot-btn ${online ? "" : "on"}`} onClick={() => { setOnline(false); setRoom(null); setErr(""); }}><b>มาคลินิก</b></button>
            <button type="button" role="radio" aria-checked={online} className={`appt-slot-btn ${online ? "on" : ""}`} disabled={seriesMode}
              title={seriesMode ? "ชุดฉีดหลายเข็มทำนัดออนไลน์ไม่ได้" : undefined} onClick={() => { setOnline(true); setErr(""); }}><b>ออนไลน์</b></button>
          </div>
        </fieldset>
      )}
      {online && <TelemedPicker value={room} onChange={(v) => { setRoom(v); setErr(""); }} />}

      {creating && !online && (
        <div className="appt-series-setup">
          {(() => {
            const all = data?.templates ?? [];
            const vaccines = [...new Set(all.map((t) => t.vaccine?.trim()).filter((v): v is string => !!v))];
            const others = all.filter((t) => !t.vaccine?.trim());
            const regimens = vaccine ? all.filter((t) => t.vaccine?.trim() === vaccine) : [];
            const chosen = all.find((t) => t.id === templateId);
            const value = vaccine ? `v:${vaccine}` : templateId ? `t:${templateId}` : "";
            const pick = (v: string) => {
              if (!v) { setVaccine(""); applyTemplate(""); return; }
              if (v.startsWith("t:")) { setVaccine(""); applyTemplate(v.slice(2)); return; }
              const name = v.slice(2);
              const list = all.filter((t) => t.vaccine?.trim() === name);
              setVaccine(name);
              // สูตรเดียว = ลงนัดเลย · หลายสูตร = รอติ๊กเลือกสูตร
              applyTemplate(list.length === 1 ? list[0].id : "");
            };
            return (
              <>
                {/* ติ๊ก "ชุดฉีดหลายเข็ม" แล้วค่อยเลือกวัคซีนได้ · ช่องเลือกอยู่บรรทัดเดียวกับช่องติ๊ก */}
                <div className="appt-series-top">
                  <label className="raw">
                    <input type="checkbox" checked={seriesMode} disabled={blocks.length > 0 || !!templateId} onChange={(e) => setSeriesOn(e.target.checked)} />
                    ชุดฉีดหลายเข็ม (วัคซีน ฯลฯ)
                  </label>
                  {seriesMode && all.length > 0 && (
                    <label className="appt-template">
                      <select aria-label="วัคซีน / template ชุดนัด" value={value} onChange={(e) => pick(e.target.value)}>
                        <option value="">— เลือกวัคซีน —</option>
                        {vaccines.length > 0 && <optgroup label="วัคซีน">{vaccines.map((v) => <option key={v} value={`v:${v}`}>{v}</option>)}</optgroup>}
                        {others.length > 0 && <optgroup label="template อื่น">{others.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.name} ({t.items.length} นัด)</option>)}</optgroup>}
                      </select>
                    </label>
                  )}
                </div>
                {seriesMode && regimens.length > 1 && (
                  <div className="appt-regimens" role="radiogroup" aria-label={`สูตร${vaccine}`}>
                    <span className="small muted">สูตร</span>
                    {regimens.map((t) => (
                      <button key={t.id} type="button" role="radio" aria-checked={templateId === t.id} title={t.note ?? undefined}
                        className={`appt-chip appt-regimen ${templateId === t.id ? "on" : ""}`} onClick={() => applyTemplate(t.id)}>
                        {t.code || t.name}
                      </button>
                    ))}
                    {chosen?.note && <span className="small muted appt-regimen-note">{chosen.note}</span>}
                  </div>
                )}
                {seriesMode && vaccine && regimens.length === 1 && regimens[0].note && <span className="small muted">{regimens[0].code ? `${regimens[0].code} · ` : ""}{regimens[0].note}</span>}
              </>
            );
          })()}
          {seriesMode && (
            <div className="appt-dose-row">
              <label>วันนี้ฉีดเข็มที่
                <input type="number" min={1} max={39} inputMode="numeric" value={doseToday}
                  onChange={(e) => setDoseToday(Math.max(1, Math.min(39, Math.floor(Number(e.target.value)) || 1)))} />
              </label>
              <span className="muted small">นัดแรกคือ{mainLabel} · บันทึกเข็ม {doseToday}{doseToday > 1 && firstDoseDate ? " และเข็ม 1" : ""} เป็น "ฉีดแล้ว"</span>
            </div>
          )}
          {seriesMode && doseToday > 1 && (
            <fieldset className="appt-field appt-first-dose">
              <legend>ฉีดเข็ม 1 เมื่อ</legend>
              <div className="appt-date-row">
                <span className="muted small">ฉีดมาแล้ว</span>
                <DateOffsetField label="ฉีดเข็ม 1 มาแล้วกี่วัน สัปดาห์ หรือเดือน นับย้อนจากวันนี้" ask="ฉีดมาแล้วกี่" offset={firstAgo} onOffset={setFirstAgoOffset} />
                <button type="button" className={`appt-chip ${firstCal ? "on" : ""}`} aria-expanded={!!firstCal}
                  onClick={() => setFirstCal(firstCal ? null : monthOf(firstDoseDate || today))}>ปฏิทิน</button>
              </div>
              {firstCal && (
                <MonthCalendar plain label="ปฏิทินเลือกวันที่ฉีดเข็ม 1" month={firstCal} onMonth={setFirstCal} selected={firstDoseDate} max={today}
                  onPick={(d) => { pickFirstDose(d); setFirstCal(null); }} />
              )}
              <div className={`appt-date-big ${firstDoseDate ? "" : "muted"}`}>{firstDoseDate ? thaiMediumDate(firstDoseDate) : "ยังไม่ได้เลือกวัน"}</div>
            </fieldset>
          )}
          {seriesMode && doseToday > 1 && !firstDoseDate && usesFirst && (
            <div className="appt-warn">ยังไม่ได้กรอกวันที่ฉีดเข็ม 1 — นัดที่นับจากเข็ม 1 คำนวณจากวันนี้แทน ตรวจวันอีกครั้ง</div>
          )}
        </div>
      )}

      {!online && !onlineBooked && <fieldset className={`appt-field ${seriesMode ? "appt-series-block first" : ""}`}>
        <legend>{seriesMode ? <input className="series-label" aria-label="ชื่อนัดแรก" value={mainLabel} onChange={(e) => setFirstLabel(e.target.value)} /> : "วันนัด"}</legend>
        <div className="appt-date-row">
          <span className="muted small">นัดอีก</span>
          <DateOffsetField label="นัดอีกกี่วัน สัปดาห์ หรือเดือน นับจากวันนี้" offset={offset} onOffset={setOffset} />
          <button type="button" className={`appt-chip ${showCalendar ? "on" : ""}`} aria-expanded={showCalendar}
            onClick={() => { setShowCalendar(!showCalendar); setCalendarMonth(monthOf(form.appoint_date || today)); }}>ปฏิทิน</button>
        </div>
        {showCalendar && (
          <MonthCalendar month={calendarMonth} onMonth={setCalendarMonth} selected={form.appoint_date} min={today}
            counts={counts} schedule={schedule} onPick={pickDate} />
        )}
        <DateSummary date={form.appoint_date} schedule={schedule} counts={counts} onMove={pickDate} />
        <TimeChoice date={form.appoint_date} schedule={schedule} counts={counts} mode={form.time_mode} slotId={form.slot_id} timeStart={form.time_start}
          notice={slotNotice.main} onChange={(p) => { setSlotNotice((n) => ({ ...n, main: "" })); set(p); }} />
        {outside && (
          <label className="appt-warn raw">
            <input type="checkbox" checked={outsideOk} onChange={(e) => setOutsideOk(e.target.checked)} />
            นอกเวลาทำการ — ยืนยันนัดเวลานี้
          </label>
        )}
      </fieldset>}
      {onlineBooked && <div className="appt-link-state">นัดออนไลน์เปลี่ยนเวลาไม่ได้ · ถ้าต้องการเวลาอื่น ให้ยกเลิกแล้วทำนัดใหม่</div>}

      {creating && blocks.map((b, i) => (
        <fieldset key={b.key} className="appt-field appt-series-block">
          <legend className="series-head">
            <input className="series-label" aria-label={`ชื่อนัดที่ ${i + 2}`} value={blockLabel(b, i)} onChange={(e) => setBlock(b.key, { label: e.target.value })} />
            <button type="button" className="btn ghost small" aria-label={`ลบ ${blockLabel(b, i)}`} onClick={() => setBlocks((bs) => bs.filter((x) => x.key !== b.key))}>ลบ</button>
          </legend>
          <div className="appt-date-row">
            <span className="muted small">อีก</span>
            <DateOffsetField label={`${blockLabel(b, i)} อีกกี่วัน สัปดาห์ หรือเดือน`} offset={b.offset} onOffset={(o) => setBlock(b.key, { offset: o })} />
            <button type="button" className={`appt-chip ${blockCal?.key === b.key ? "on" : ""}`} aria-expanded={blockCal?.key === b.key}
              disabled={!blockBase(b, i)} title={blockBase(b, i) ? undefined : "เลือกวันนัดก่อนหน้าก่อน"}
              onClick={() => setBlockCal(blockCal?.key === b.key ? null : { key: b.key, month: monthOf(dates[i] || blockBase(b, i) || today) })}>ปฏิทิน</button>
            <label className="raw small">นับจาก
              <select value={b.from} onChange={(e) => setBlock(b.key, { from: e.target.value as SeriesFrom })}>
                <option value="first">วันฉีดเข็ม 1</option>
                <option value="previous">นัดก่อนหน้า</option>
              </select>
            </label>
          </div>
          {blockCal?.key === b.key && blockBase(b, i) && (
            <MonthCalendar month={blockCal.month} onMonth={(m) => setBlockCal({ key: b.key, month: m })} selected={dates[i]}
              min={blockBase(b, i)} max={addDays(blockBase(b, i), 999)} counts={counts} schedule={schedule}
              label={`ปฏิทินเลือกวัน${blockLabel(b, i)}`} onPick={(d) => pickBlockDate(b, i, d)} />
          )}
          <DateSummary date={dates[i]} schedule={schedule} counts={counts} onMove={(d) => pickBlockDate(b, i, d)} />
          <TimeChoice date={dates[i]} schedule={schedule} counts={counts} mode={b.time_mode} slotId={b.slot_id} timeStart={b.time_start}
            notice={slotNotice[b.key]} onChange={(p) => { setSlotNotice((n) => ({ ...n, [b.key]: "" })); setBlock(b.key, p); }} />
        </fieldset>
      ))}
      {creating && !online && (
        <button type="button" className="btn ghost small appt-add-next" onClick={() => setBlocks((bs) => {
          const prev = bs.at(-1) ?? form;
          return [...bs, newBlock({ time_mode: prev.time_mode, slot_id: prev.slot_id, time_start: prev.time_start })];
        })}>+ เพิ่มนัดถัดไป</button>
      )}

      <div className="appt-grid">
        <label className="span4">การปฏิบัติตัว (ส่งในข้อความนัดและพิมพ์บนใบนัด)
          <textarea rows={2} value={form.instructions} onChange={(e) => { touched.current.instructions = true; set({ instructions: e.target.value }); }} placeholder="เช่น งดน้ำงดอาหาร 8–12 ชม." />
        </label>
        {!online && !onlineBooked && <div className="span2 appt-field">
          <span className="appt-field-label">ผู้นัด</span>
          <ProviderSelect value={form.provider} options={data?.providers ?? []} onChange={(v) => set({ provider: v })} />
        </div>}
        <label className="span2">หมายเหตุ (ภายใน/บนใบนัด)
          <input value={form.note} onChange={(e) => set({ note: e.target.value })} autoComplete="off" />
        </label>
      </div>

      {creating && (
        <div className={`appt-link-state ${willSend ? "ok" : ""}`}>
          {conversationId ? "จะส่งข้อความนัดเข้าแชทนี้ทันทีที่บันทึก"
            : data?.linked ? `HN นี้มีแชท ${channelName(data.linked.channel)} แล้ว — จะส่งข้อความนัดทันทีที่บันทึก`
            : "ยังไม่มีแชท — ให้คนไข้สแกน QR บนใบนัด"}
          {seriesMode && ` · ชุดนัด ${blocks.length + 1} นัด (ข้อความและใบนัดใบเดียวแสดงทุกเข็ม)`}
        </div>
      )}
      {err && <div className="error small" role="alert">{err}</div>}
      {moved && seriesFollowing > 0 ? (
        <div className="appt-shift-ask">
          <span className="small">เลื่อนนัดถัดไปในชุดตามด้วยไหม? ({seriesFollowing} นัด เฉพาะที่นับจากนัดนี้)</span>
          <div className="row">
            <button type="button" className="btn primary" disabled={busy} onClick={() => save(null, true)}>บันทึก + เลื่อนนัดถัดไปตาม</button>
            <button type="button" className="btn outline" disabled={busy} onClick={() => save(null, false)}>เฉพาะนัดนี้</button>
            <button type="button" className="btn ghost" onClick={onCancel}>ยกเลิก</button>
          </div>
        </div>
      ) : (
        <div className="row">
          <button className="btn primary" disabled={busy}>{busy ? "กำลังบันทึก…" : saveLabel ?? (appointmentId ? "บันทึกการแก้ไข" : seriesMode ? `บันทึกชุดนัด (${blocks.length + 1} นัด)` : "บันทึกนัด")}</button>
          <button type="button" className="btn ghost" onClick={onCancel}>ยกเลิก</button>
        </div>
      )}
    </form>
  );
}
