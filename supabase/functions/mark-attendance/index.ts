// pg_cron เรียกทุกชั่วโมง: ตัดสินมาตามนัด/ไม่มาของวันที่ผ่านเวลาปิดแล้ว (วันนี้หลัง 21:00 หรือวันก่อนหน้าที่ยังค้าง)
// มี visit ของ HN นั้นวันนัด → attended · มาวันอื่นห่างไม่เกิน 7 วัน → wrong_date (มาผิดนัด) · ไม่พบ → no_show ไม่ส่งข้อความหาคนไข้
// วันละครั้ง (รอบ 21:00) ตรวจซ้ำ: ไม่มาตามนัดที่มาทีหลัง → มาผิดนัด · นัดที่ยังไม่ถึงแต่มาก่อนแล้ว → มาผิดนัด (ไม่ส่งเตือนอีก)
// ?backfill_days=30 ตรวจซ้ำย้อนหลังเกิน 7 วัน (รันครั้งเดียวหลัง deploy)
// ดึง ovst_list ไม่ได้ (iService ล่ม) → ห้ามตัดสิน no_show ลองใหม่รอบถัดไปจนสำเร็จ (ย้อนหลังสูงสุด 7 วัน)
// deploy: supabase functions deploy mark-attendance --no-verify-jwt (ตรวจ x-cron-secret กับ Vault ผ่าน verify_cron_secret)
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { bangkokToday, listPatient, normalizeName, samePhone, visitsOn, type Visit } from "../_shared/iservice.ts";
import { saveVisits } from "../_shared/his-cache.ts";
import { decideAttendance, normHn, visitDatesByHn, WRONG_DATE_WINDOW_DAYS } from "../_shared/attendance-match.ts";
import { visitsBetween } from "../_shared/iservice.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const DECIDE_AFTER_HOUR = 21;
const LOOKBACK_DAYS = 7;
const OPEN = ["scheduled", "confirmed", "reschedule_requested"];

const bangkokHour = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", hour12: false }).format(new Date()).replace("24", "0"));
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type Due = { id: string; hn: string | null; status: string; patient_name: string; phone: string | null; created_at: string; appoint_date: string };
type ByHn = Map<string, Set<string>>;
type Used = Map<string, Map<string, string>>; // HN → วันที่ visit → id นัดที่ใช้ visit นั้นแล้ว

/** visit ที่นัดอื่นใช้ไปแล้ว: มาตามนัดวันนั้น หรือมาผิดนัดวันนั้น */
async function usedVisits(db: SupabaseClient, from: string, to: string): Promise<Used> {
  const { data } = await db.from("appointments").select("id, hn, status, appoint_date, attended_on")
    .not("hn", "is", null).in("status", ["attended", "wrong_date"])
    .or(`and(status.eq.attended,appoint_date.gte.${from},appoint_date.lte.${to}),and(status.eq.wrong_date,attended_on.gte.${from},attended_on.lte.${to})`);
  const m: Used = new Map();
  for (const a of (data ?? []) as { id: string; hn: string; status: string; appoint_date: string; attended_on: string | null }[]) {
    const d = a.status === "attended" ? a.appoint_date : a.attended_on;
    if (!d) continue;
    const k = normHn(a.hn);
    if (!m.has(k)) m.set(k, new Map());
    m.get(k)!.set(d, a.id);
  }
  return m;
}
const usedFor = (used: Used, hn: string, selfId: string) =>
  [...(used.get(normHn(hn)) ?? new Map<string, string>()).entries()].filter(([, id]) => id !== selfId).map(([d]) => d);
const markUsed = (used: Used, hn: string, date: string, id: string) => {
  const k = normHn(hn);
  if (!used.has(k)) used.set(k, new Map());
  used.get(k)!.set(date, id);
};
const bangkokDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

/** visit ช่วงวันที่ → HN → วันที่มา (ดึงไม่ได้ = null ใช้ visit ของวันนัดอย่างเดียว) */
async function windowVisits(from: string, to: string): Promise<ByHn | null> {
  try { return visitDatesByHn(await visitsBetween(from, to)); }
  catch (e) { console.error("ovst_list window failed", e instanceof Error ? e.message.slice(0, 200) : e); return null; }
}

async function setWrongDate(db: SupabaseClient, a: { id: string; status: string }, on: string, now: string) {
  const { data: updated } = await db.from("appointments").update({ status: "wrong_date", attended_on: on, updated_at: now }).eq("id", a.id).eq("status", a.status).select("id");
  if (updated?.length) await db.from("appointment_events").insert({ appointment_id: a.id, kind: "wrong_date", actor: "system", detail: { source: "ovst_list", on } });
  return !!updated?.length;
}

/** ตรวจซ้ำ: ไม่มาตามนัด (ย้อน days วัน) ที่มาทีหลัง และนัดที่ยังไม่ถึง (7 วันข้างหน้า) ที่มาก่อนแล้ว → มาผิดนัด */
async function recheck(db: SupabaseClient, today: string, days: number, byHn: ByHn, used: Used) {
  const now = new Date().toISOString();
  const { data } = await db.from("appointments").select("id, hn, status, appoint_date, created_at")
    .not("hn", "is", null).neq("series_done", true)
    .or(`and(status.eq.no_show,appoint_date.gte.${addDays(today, -days)}),and(status.in.(scheduled,confirmed),appoint_date.gt.${today},appoint_date.lte.${addDays(today, WRONG_DATE_WINDOW_DAYS)})`);
  let late = 0, early = 0;
  for (const a of (data ?? []) as Due[]) {
    const d = decideAttendance(a.appoint_date, byHn.get(normHn(a.hn!)) ?? [], bangkokDate(a.created_at), usedFor(used, a.hn!, a.id));
    if (d.status !== "wrong_date") continue;
    if (await setWrongDate(db, a, d.on, now)) { markUsed(used, a.hn!, d.on, a.id); if (a.status === "no_show") late++; else early++; }
  }
  return { late, early };
}

async function decideDate(db: SupabaseClient, date: string, due: Due[], visits: Visit[], byHn: ByHn | null, used: Used) {
  const came = new Set(visits.map((v) => normHn(v.hn)));
  const result = { date, attended: 0, no_show: 0, wrong_date: 0, suggested: 0 };
  const now = new Date().toISOString();
  // HN ที่มีนัดใน DocDesk อยู่แล้ว ไม่ใช่คนไข้ใหม่
  const knownHns = new Set(due.map((a) => a.hn?.trim()).filter(Boolean));
  for (const a of due) {
    if (!a.hn?.trim()) {
      // คนไข้ใหม่ที่นัดจากแชท: visit วันนัดที่ชื่อตรง (และเช็กเบอร์จาก list_patient ถ้ามี) → เสนอให้แอดมินยืนยัน
      const target = normalizeName(a.patient_name);
      const candidates = target.length >= 4 ? visits.filter((v) => !knownHns.has(v.hn.trim()) && normalizeName(v.name) === target) : [];
      if (candidates.length) {
        for (const v of candidates.slice(0, 3)) {
          let matchedBy = "name";
          if (a.phone) {
            const p = await listPatient({ hn: v.hn }).then((list) => list[0]).catch(() => undefined);
            if (p?.phone && samePhone(p.phone, a.phone)) matchedBy = "name_phone";
          }
          const { error: insErr } = await db.from("appointment_hn_matches")
            .upsert({ appointment_id: a.id, hn: v.hn.trim(), his_name: v.name, matched_by: matchedBy }, { onConflict: "appointment_id,hn", ignoreDuplicates: true });
          if (insErr) console.error("match insert failed", insErr.code);
        }
        await db.from("appointment_events").insert({ appointment_id: a.id, kind: "hn_match_suggested", actor: "system", detail: { candidates: candidates.length } });
        result.suggested++;
        continue;
      }
      const { data: updated } = await db.from("appointments").update({ status: "no_show", updated_at: now }).eq("id", a.id).eq("status", a.status).select("id");
      if (updated?.length) {
        await db.from("appointment_events").insert({ appointment_id: a.id, kind: "no_show", actor: "system", detail: { source: "ovst_list", reason: "ไม่พบ visit ที่ชื่อตรง" } });
        result.no_show++;
      }
      continue;
    }
    // มีข้อมูลช่วงวัน: มาวันนัด / มาผิดนัด / ไม่มา · ไม่มี (ดึงช่วงไม่ได้): ดูแค่วันนัด แล้วให้รอบตรวจซ้ำแก้ทีหลัง
    const decision = byHn ? decideAttendance(date, byHn.get(normHn(a.hn)) ?? [], bangkokDate(a.created_at), usedFor(used, a.hn, a.id))
      : came.has(normHn(a.hn)) ? { status: "attended" as const } : { status: "no_show" as const };
    if (decision.status === "wrong_date") {
      if (await setWrongDate(db, a, decision.on, now)) { markUsed(used, a.hn, decision.on, a.id); result.wrong_date++; }
      continue;
    }
    const status = decision.status;
    const { data: updated } = await db.from("appointments").update({ status, updated_at: now }).eq("id", a.id).eq("status", a.status).select("id");
    if (!updated?.length) continue;
    if (status === "attended") markUsed(used, a.hn, date, a.id);
    await db.from("appointment_events").insert({ appointment_id: a.id, kind: status, actor: "system", detail: { source: "ovst_list" } });
    result[status as "attended" | "no_show"]++;
  }
  return result;
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // ค่าลับอยู่ใน Supabase Vault (docdesk_cron_secret) pg_cron อ่านจาก Vault ตอนเรียก
  const { data: ok } = await db.rpc("verify_cron_secret", { p_secret: req.headers.get("x-cron-secret") ?? "" });
  if (ok !== true) return json({ error: "unauthorized" }, 401);

  const today = bangkokToday();
  const backfill = Math.min(60, Math.max(0, Number(new URL(req.url).searchParams.get("backfill_days")) || 0));
  // วันนี้ตัดสินหลัง 21:00 เท่านั้น วันก่อนหน้าตัดสินได้เลย
  const lastDate = bangkokHour() >= DECIDE_AFTER_HOUR ? today : addDays(today, -1);
  const { data: openRows, error } = await db.from("appointments").select("appoint_date")
    .gte("appoint_date", addDays(today, -LOOKBACK_DAYS)).lte("appoint_date", lastDate).in("status", OPEN);
  if (error) return json({ error: "อ่านนัดไม่สำเร็จ" }, 500);
  const { data: doneRows } = await db.from("attendance_runs").select("visit_date").not("done_at", "is", null)
    .gte("visit_date", addDays(today, -LOOKBACK_DAYS));
  const done = new Set(((doneRows ?? []) as { visit_date: string }[]).map((r) => r.visit_date));
  const dates = [...new Set(((openRows ?? []) as { appoint_date: string }[]).map((r) => r.appoint_date))].filter((d) => !done.has(d)).sort();

  const results: unknown[] = [];
  // ตรวจซ้ำวันละครั้ง (รอบ 21:00) หรือเมื่อสั่ง backfill · ดึง visit ช่วงเดียวใช้ทั้งการตัดสินและการตรวจซ้ำ
  const doRecheck = backfill > 0 || bangkokHour() === DECIDE_AFTER_HOUR;
  const lookback = Math.max(LOOKBACK_DAYS, backfill);
  const earliest = [dates[0] ?? today, doRecheck ? addDays(today, -lookback) : today].sort()[0];
  const byHn = dates.length || doRecheck ? await windowVisits(addDays(earliest, -WRONG_DATE_WINDOW_DAYS), today) : null;
  const used = byHn ? await usedVisits(db, addDays(earliest, -2 * WRONG_DATE_WINDOW_DAYS), addDays(today, WRONG_DATE_WINDOW_DAYS)) : new Map();
  for (const date of dates) {
    const { data: rows } = await db.from("appointments").select("id, hn, status, patient_name, phone, created_at, appoint_date").eq("appoint_date", date).in("status", OPEN);
    const due = (rows ?? []) as Due[];
    const { data: run } = await db.from("attendance_runs").select("attempts").eq("visit_date", date).maybeSingle();
    const attempts = ((run?.attempts as number | undefined) ?? 0) + 1;
    let visits: Visit[];
    try {
      visits = await visitsOn(date);
      // ไม่มี visit เลยทั้งวันแต่มีนัด น่าจะเป็นปัญหาของระบบมากกว่าคนไข้ไม่มาทุกคน ลองใหม่รอบถัดไป
      if (!visits.length) throw new Error("ไม่พบ visit ของวันนี้");
    } catch (e) {
      const message = e instanceof Error ? e.message.slice(0, 200) : String(e);
      console.error("ovst_list failed", date, message);
      await db.from("attendance_runs").upsert({ visit_date: date, attempts, last_error: message, updated_at: new Date().toISOString() }, { onConflict: "visit_date" });
      results.push({ date, retry: true, error: message });
      continue;
    }
    await saveVisits(db, visits);
    results.push(await decideDate(db, date, due, visits, byHn, used));
    await db.from("attendance_runs").upsert({ visit_date: date, attempts, done_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() }, { onConflict: "visit_date" });
  }
  const rechecked = doRecheck && byHn ? await recheck(db, today, lookback, byHn, used) : null;
  return json({ today, processed: results, rechecked });
});
