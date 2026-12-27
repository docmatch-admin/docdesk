"use client";

import { useEffect, useMemo, useState } from "react";
import { dmyAt } from "@/lib/date-format";
import { weekdayOf, bangkokToday } from "@/lib/appointment-rules";
import type { TelemedDoctor, TelemedSlot } from "@/lib/telemed-rules";

const DOW = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
export interface OnlineChoice { doctor_id: string; doctor_name: string; scheduled_at: string }

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? "โหลดข้อมูลไม่สำเร็จ");
  return j as T;
}

/** เลือกแพทย์ → วัน → เวลา ของนัดออนไลน์ (ช่องว่างจริงจากเทเลเมด · จองซ้ำกันไม่ได้) */
export function TelemedPicker({ value, onChange }: { value: OnlineChoice | null; onChange: (v: OnlineChoice | null) => void }) {
  const [doctors, setDoctors] = useState<TelemedDoctor[] | null>(null);
  const [doctor, setDoctor] = useState<TelemedDoctor | null>(null);
  const [dates, setDates] = useState<{ date: string; open: boolean }[] | null>(null);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<TelemedSlot[] | null>(null);
  const [err, setErr] = useState("");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let alive = true;
    setErr("");
    get<{ doctors: TelemedDoctor[] }>("/api/telemed/doctors").then((j) => { if (alive) { setDoctors(j.doctors); if (j.doctors.length === 1) setDoctor(j.doctors[0]); } }, (e: Error) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [tries]);
  useEffect(() => {
    if (!doctor) return;
    let alive = true;
    setDates(null); setSlots(null); setDate(""); setErr("");
    get<{ dates: { date: string; open: boolean }[] }>(`/api/telemed/slots?doctor=${doctor.id}`).then((j) => {
      if (!alive) return;
      const open = j.dates.filter((d) => d.open);
      setDates(open);
      if (open[0]) setDate(open[0].date);
    }, (e: Error) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [doctor, tries]);
  useEffect(() => {
    if (!doctor || !date) return;
    let alive = true;
    setSlots(null);
    get<{ slots: TelemedSlot[] }>(`/api/telemed/slots?doctor=${doctor.id}&date=${date}`).then((j) => alive && setSlots(j.slots), (e: Error) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [doctor, date, tries]);

  const today = bangkokToday();
  const free = useMemo(() => (slots ?? []).filter((s) => s.available), [slots]);
  const parts = [{ label: "เช้า", list: free.filter((s) => s.time < "12:00") }, { label: "บ่าย", list: free.filter((s) => s.time >= "12:00") }].filter((p) => p.list.length);

  if (err) return <div className="appt-warn" role="alert">{err}<button type="button" className="btn ghost small" onClick={() => setTries((n) => n + 1)}>ลองใหม่</button></div>;
  if (!doctors) return <div className="muted small">กำลังโหลดแพทย์…</div>;
  if (!doctors.length) return <div className="muted small">ยังไม่มีแพทย์รับปรึกษาออนไลน์</div>;
  return (
    <>
      <fieldset className="appt-field">
        <legend>แพทย์</legend>
        <div className="tele-doctors" role="radiogroup" aria-label="แพทย์">
          {doctors.map((d) => (
            <button type="button" key={d.id} role="radio" aria-checked={doctor?.id === d.id} className={`tele-doctor ${doctor?.id === d.id ? "on" : ""}`}
              onClick={() => { if (doctor?.id !== d.id) { setDoctor(d); onChange(null); } }}>
              <b>{d.full_name}</b>
              <span>{d.schedule.length ? [...d.schedule].sort((a, b) => a.day_of_week - b.day_of_week).map((s) => DOW[s.day_of_week]).join(" ") : "ยังไม่มีตารางออกตรวจ"}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {doctor && (
        <fieldset className="appt-field">
          <legend>วันและเวลา</legend>
          {!dates ? <div className="muted small">กำลังโหลดวันว่าง…</div> : !dates.length ? <div className="appt-warn">ไม่มีเวลาว่างใน 14 วันนี้ เลือกแพทย์ท่านอื่น</div> : (
            <>
              <div className="appt-chips" role="radiogroup" aria-label="วัน">
                {dates.map((d) => (
                  <button type="button" key={d.date} role="radio" aria-checked={date === d.date} className={`appt-chip ${date === d.date ? "on" : ""}`}
                    onClick={() => { if (date !== d.date) { setDate(d.date); onChange(null); } }}>
                    {d.date === today ? "วันนี้" : DOW[weekdayOf(d.date)]} {dmyAt(`${d.date}T12:00:00+07:00`)}
                  </button>
                ))}
              </div>
              {!slots ? <div className="muted small">กำลังโหลดเวลา…</div> : !parts.length ? <div className="appt-warn">วันนี้เต็มแล้ว เลือกวันอื่น</div> : parts.map((p) => (
                <div key={p.label} className="tele-part">
                  <span className="muted small">{p.label}</span>
                  <div className="tele-slots" role="radiogroup" aria-label={`เวลา${p.label}`}>
                    {p.list.map((s) => (
                      <button type="button" key={s.iso} role="radio" aria-checked={value?.scheduled_at === s.iso} className={`tele-slot ${value?.scheduled_at === s.iso ? "on" : ""}`}
                        onClick={() => onChange({ doctor_id: doctor.id, doctor_name: doctor.full_name, scheduled_at: s.iso })}>{s.time}</button>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
        </fieldset>
      )}
    </>
  );
}
