import { bangkokToday } from "./appointment-rules";
import { deliverAppointment, findLinkedConversation, insertWithCode, loadAppointment, logAppointmentEvent, APPOINTMENT_COLUMNS } from "./appointment-store";
import type { Appointment } from "./appointment-rules";
import { autoRecordVisits } from "./health-book-staff";
import { drugKey } from "./rx-capture";
import { normalizeHn } from "./patient-link-store";
import { supabaseAdmin } from "./supabase/admin";
import {
  CANCEL_PREFIX, joinReminderDue, rxIcode, rxUsageText, TELEMED_FOLLOW_DAYS, TELEMED_PURPOSE, TELEMED_TAG, telemedVn, whenOf,
  type TelemedAppointment, type TelemedEvent, type TelemedRxItem,
} from "./telemed-rules";

/**
 * เหตุการณ์จาก HappiWell Telemed (telemed ส่งซ้ำได้ ทุกอย่างในนี้ต้องทำซ้ำแล้วไม่เกิดผลซ้ำ)
 * upsert = จอง/ย้ายเวลาในเทเลเมด · room_open = แพทย์เปิดห้อง · completed = ตรวจเสร็จ + ใบสั่งยา · rx = แก้ใบสั่งยาทีหลัง · cancelled
 */
const db = () => supabaseAdmin();
const OPEN = ["scheduled", "confirmed", "reschedule_requested"];
const nowIso = (now: number) => new Date(now).toISOString();

async function findAppointment(t: TelemedAppointment): Promise<Appointment | null> {
  const { data } = await db().from("appointments").select(APPOINTMENT_COLUMNS).eq("telemed_id", t.telemed_id).maybeSingle();
  return (data as unknown as Appointment | null) ?? null;
}

/** นัดที่คนไข้จองเองในเทเลเมด → นัดใน DocDesk (มีแล้ว = คืนของเดิม) */
export async function ensureAppointment(t: TelemedAppointment, now = Date.now()): Promise<{ appointment: Appointment | null; created: boolean }> {
  const old = await findAppointment(t);
  if (old) return { appointment: old, created: false };
  // นัดที่ DocDesk เพิ่งจอง: เหตุการณ์มาถึงก่อนบันทึกเสร็จ ไม่สร้างซ้ำ
  if (t.docdesk_appointment_id) return { appointment: null, created: false };
  const hn = normalizeHn(t.hn);
  try {
    const appointment = await insertWithCode({
      hn, patient_name: t.patient_name ?? "คนไข้เทเลเมด", phone: t.phone, ...whenOf(t.scheduled_at), time_mode: "exact", slot_id: null, time_end: null,
      purpose_id: null, purpose_text: TELEMED_PURPOSE, instructions: null, provider: t.doctor_name, note: null,
      source: "telemed", status: "scheduled", conversation_id: await findLinkedConversation(hn), created_by: null, updated_at: nowIso(now),
      telemed_id: t.telemed_id, join_url: t.join_url,
    });
    await logAppointmentEvent(appointment.id, "created", "customer", { detail: { from: "telemed", online: true } });
    return { appointment, created: true };
  } catch (e) {
    // ส่งซ้ำพร้อมกัน: อีกคำขอสร้างไปแล้ว
    const again = await findAppointment(t);
    if (again) return { appointment: again, created: false };
    throw e;
  }
}

export async function handleTelemedEvent(event: TelemedEvent, t: TelemedAppointment, now = Date.now()): Promise<string> {
  if (event === "rx") return saveRx(t, now);
  if (event === "upsert") {
    const { appointment: a, created } = await ensureAppointment(t, now);
    if (!a) return "pending";
    if (created) {
      if (a.conversation_id) await deliverAppointment(a, "new", { actor: "system", now });
      return "created";
    }
    const when = whenOf(t.scheduled_at);
    if (!OPEN.includes(a.status) || (a.appoint_date === when.appoint_date && a.time_start.slice(0, 5) === when.time_start)) return "same";
    await db().from("appointments").update({
      ...when, provider: t.doctor_name ?? a.provider, status: "scheduled", reminder_sent_at: null, reminder_attempted_at: null, join_reminder_sent_at: null, room_open_sent_at: null, updated_at: nowIso(now),
    }).eq("id", a.id);
    await logAppointmentEvent(a.id, "rescheduled", "system", { detail: { from: `${a.appoint_date} ${a.time_start.slice(0, 5)}`, to: `${when.appoint_date} ${when.time_start}` } });
    const moved = await loadAppointment(a.id);
    if (moved?.conversation_id) await deliverAppointment(moved, "changed", { actor: "system", now, previous: { appoint_date: a.appoint_date, time_mode: a.time_mode, time_start: a.time_start, time_end: a.time_end } });
    return "moved";
  }

  // เหตุการณ์ upsert อาจหาย: สร้างนัดให้ก่อน
  const { appointment: a } = await ensureAppointment(t, now);
  if (event === "cancelled") {
    if (!a || t.cancelled_reason?.startsWith(CANCEL_PREFIX)) return "same";
    const { data } = await db().from("appointments").update({
      status: "cancelled", cancel_reason_code: "other", cancel_reason: `จากเทเลเมด: ${t.cancelled_reason ?? "ไม่ระบุเหตุผล"}`.slice(0, 300), cancelled_at: nowIso(now), updated_at: nowIso(now),
    }).eq("id", a.id).in("status", OPEN).select("id");
    if (!data?.length) return "same";
    await logAppointmentEvent(a.id, "cancelled", "system", { detail: { reason: t.cancelled_reason ?? "", source: "telemed", previous_status: a.status } });
    if (a.conversation_id) await deliverAppointment({ ...a, status: "cancelled" }, "cancelled", { actor: "system", now });
    return "cancelled";
  }
  if (event === "room_open") {
    if (!a?.conversation_id || !OPEN.includes(a.status)) return "same";
    // จองสิทธิ์ส่งก่อน: แพทย์ออก-เข้าห้องซ้ำ หรือเหตุการณ์ซ้ำ คนไข้ได้ข้อความเดียว
    const { data } = await db().from("appointments").update({ room_open_sent_at: nowIso(now) }).eq("id", a.id).is("room_open_sent_at", null).select("id");
    if (!data?.length) return "same";
    return (await deliverAppointment({ ...a, join_url: a.join_url ?? t.join_url }, "ready", { actor: "system", now })).sent ? "sent" : "not_sent";
  }
  // completed
  if (a) {
    const { data } = await db().from("appointments").update({
      status: "attended", updated_at: nowIso(now),
      ...(a.conversation_id ? { telemed_follow_until: nowIso(now + TELEMED_FOLLOW_DAYS * 86_400_000) } : {}),
    }).eq("id", a.id).in("status", [...OPEN, "no_show"]).select("id");
    if (data?.length) {
      await logAppointmentEvent(a.id, "attended", "system", { detail: { source: "telemed" } });
      if (a.conversation_id) await db().rpc("set_conversation_tag", { p_conversation: a.conversation_id, p_tag: TELEMED_TAG, p_action: "add", p_by: "system" });
    }
  }
  return t.rx?.length ? saveRx(t, now) : "completed";
}

// ---------------------------------------------------------------------------
// ใบสั่งยา → visit "TM-…" ในรายการยาของคลินิก (รอพิมพ์ฉลาก → สมุดสุขภาพ) เส้นทางเดียวกับยาที่หมอสั่งใน EHP
// ---------------------------------------------------------------------------
async function saveRx(t: TelemedAppointment, now: number): Promise<string> {
  const { error } = await db().from("telemed_rx").upsert({
    telemed_id: t.telemed_id, hn: normalizeHn(t.hn), patient_name: t.patient_name, doctor_name: t.doctor_name, visit_at: t.scheduled_at, items: t.rx ?? [], applied_at: null, updated_at: nowIso(now),
  }, { onConflict: "telemed_id" });
  if (error) throw error;
  return (await applyRx(t.telemed_id, now)) ? "rx_applied" : "rx_waiting_hn";
}

interface RxDb { telemed_id: string; hn: string | null; patient_name: string | null; doctor_name: string | null; visit_at: string; items: TelemedRxItem[] }

/** ลงใบสั่งยา 1 ใบ · ไม่มี HN ทั้งในเทเลเมดและในนัด = รอ (คืน false) */
export async function applyRx(telemedId: string, now = Date.now()): Promise<boolean> {
  const { data } = await db().from("telemed_rx").select("telemed_id, hn, patient_name, doctor_name, visit_at, items").eq("telemed_id", telemedId).maybeSingle();
  const rx = data as RxDb | null;
  if (!rx) return false;
  // HN ที่เจ้าหน้าที่ใส่ในนัดมาก่อน HN ในเทเลเมด
  const { data: appt } = await db().from("appointments").select("hn").eq("telemed_id", telemedId).maybeSingle();
  const hn = normalizeHn((appt as { hn: string | null } | null)?.hn) ?? normalizeHn(rx.hn);
  if (!hn) return false;
  const vn = telemedVn(telemedId), { appoint_date: day, time_start: time } = whenOf(rx.visit_at);
  // fetched_at เก่า: ไม่ให้ระบบคิดว่าเพิ่งดึงจาก iService
  const old = "2000-01-01T00:00:00Z";
  const seen = new Set<string>();
  const items = rx.items.filter((i) => { const k = rxIcode(i); return seen.has(k) ? false : (seen.add(k), true); });

  const ok = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };
  ok(await db().from("his_visit_cache").upsert({ vn, hn, patient_name: rx.patient_name, visit_date: day, visit_time: time, doctor_name: rx.doctor_name, fetched_at: old }, { onConflict: "vn" }));
  if (items.length) {
    ok(await db().from("his_visit_drug_cache").upsert(items.map((i) => ({ vn, icode: rxIcode(i), drug_name: i.drug_name, qty: i.quantity, unit: i.unit, usage_text: null, visit_date: day, fetched_at: old })), { onConflict: "vn,icode" }));
    ok(await db().from("his_rx_usage").upsert(items.map((i) => ({ hn, visit_date: day, visit_time: time, drug_key: drugKey(i.drug_name), drug_name: i.drug_name, usage_text: rxUsageText(i), qty: i.quantity == null ? null : String(i.quantity), device_id: null, captured_at: nowIso(now) })), { onConflict: "hn,visit_date,drug_key" }));
  }
  // แพทย์แก้ใบ: ยาที่เอาออกหายจากรายการและจากสมุด (ยกเว้นที่เจ้าหน้าที่แก้เอง)
  const { data: had } = await db().from("his_visit_drug_cache").select("icode, drug_name").eq("vn", vn);
  const gone = ((had ?? []) as { icode: string; drug_name: string }[]).filter((d) => !seen.has(d.icode));
  if (gone.length) {
    await db().from("his_visit_drug_cache").delete().eq("vn", vn).in("icode", gone.map((d) => d.icode));
    await db().from("his_rx_usage").delete().eq("hn", hn).eq("visit_date", day).eq("visit_time", time).in("drug_key", gone.map((d) => drugKey(d.drug_name)));
    await db().from("hb_meds").update({ active: false, updated_at: nowIso(now) }).eq("vn", vn).is("staff_id", null).in("icode", gone.map((d) => d.icode));
  }
  // ใบเปลี่ยน: ให้ระบบตัดสินใหม่ว่าลงครบหรือยัง
  await db().from("hb_visit_reviews").delete().eq("vn", vn).is("reviewed_by", null);
  await autoRecordVisits(hn, now).catch((e) => console.error("telemed auto record failed", e instanceof Error ? e.message : e));
  ok(await db().from("telemed_rx").update({ applied_at: nowIso(now), hn }).eq("telemed_id", telemedId));
  return true;
}

// ---------------------------------------------------------------------------
// cron ทุก 15 นาที (รอบเดียวกับเตือนนัด)
// ---------------------------------------------------------------------------
export async function runTelemed(now = Date.now()): Promise<{ reminded: number; rx: number; untagged: number }> {
  const out = { reminded: 0, rx: 0, untagged: 0 };
  const { data } = await db().from("appointments").select(`${APPOINTMENT_COLUMNS}, join_reminder_sent_at`)
    .eq("appoint_date", bangkokToday(now)).in("status", ["scheduled", "confirmed"]).not("telemed_id", "is", null).is("join_reminder_sent_at", null);
  for (const a of (data ?? []) as unknown as (Appointment & { join_reminder_sent_at: string | null })[]) {
    if (!a.conversation_id || !joinReminderDue(a, now)) continue;
    const { data: mine } = await db().from("appointments").update({ join_reminder_sent_at: nowIso(now) }).eq("id", a.id).is("join_reminder_sent_at", null).select("id");
    if (mine?.length && (await deliverAppointment(a, "join", { actor: "system", now })).sent) out.reminded++;
  }
  // ใบสั่งยาที่รอ HN (เจ้าหน้าที่ใส่ HN ในนัดทีหลัง) ย้อนหลัง 14 วัน
  const { data: waiting } = await db().from("telemed_rx").select("telemed_id").is("applied_at", null).gte("updated_at", nowIso(now - 14 * 86_400_000)).limit(50);
  for (const r of (waiting ?? []) as { telemed_id: string }[]) {
    try { if (await applyRx(r.telemed_id, now)) out.rx++; } catch (e) { console.error("telemed rx failed", e instanceof Error ? e.message : e); }
  }
  // ครบ 7 วันหลังปรึกษา: เอาป้ายติดตามออก
  const { data: ended } = await db().from("appointments").select("id, conversation_id").lte("telemed_follow_until", nowIso(now)).limit(50);
  for (const r of (ended ?? []) as { id: string; conversation_id: string | null }[]) {
    await db().from("appointments").update({ telemed_follow_until: null }).eq("id", r.id);
    if (!r.conversation_id) continue;
    const { data: other } = await db().from("appointments").select("id").eq("conversation_id", r.conversation_id).gt("telemed_follow_until", nowIso(now)).limit(1);
    if (!other?.length) { await db().rpc("set_conversation_tag", { p_conversation: r.conversation_id, p_tag: TELEMED_TAG, p_action: "remove", p_by: "system" }); out.untagged++; }
  }
  return out;
}
