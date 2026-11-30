import { bangkokToday, OPEN_STATUSES, type Appointment } from "./appointment-rules";
import { repeatDate, repeatInterval, type RepeatInterval } from "./appointment-repeat";
import { supabaseAdmin } from "./supabase/admin";
import { logAppointmentEvent } from "./appointment-store";

export interface RepeatSuggestion { appointment: Appointment; interval: RepeatInterval; date: string }

type Slim = { id: string; hn: string | null; purpose_id: string | null; purpose_text: string | null; appoint_date: string; status: string };
const samePurpose = (a: Slim | Appointment, b: Slim | Appointment) =>
  a.purpose_id ? a.purpose_id === b.purpose_id : (a.purpose_text ?? "").trim() === (b.purpose_text ?? "").trim();

/**
 * คนไข้ที่ "มาแล้ววันนี้" และควรถามนัดครั้งต่อไป: มี HN, ไม่ใช่นัดในชุดวัคซีน (ชุดมีแผนของมันเอง),
 * ยังไม่มีนัดเรื่องเดียวกันค้างล่วงหน้า, ยังไม่มีใครกดจัดการ และรู้ระยะนัด (จากนัดก่อนหน้า หรือค่ามาตรฐานของเหตุผลนัด)
 */
export async function repeatCandidates(now = Date.now()): Promise<RepeatSuggestion[]> {
  const db = supabaseAdmin();
  const today = bangkokToday(now);
  const { data } = await db.from("appointments").select("*")
    .eq("appoint_date", today).eq("status", "attended").is("repeat_prompted_at", null).is("series_id", null)
    .not("hn", "is", null).order("arrived_time", { ascending: true, nullsFirst: false }).limit(30);
  const rows = ((data ?? []) as Appointment[]).filter((a) => a.hn?.trim());
  if (!rows.length) return [];
  const out: RepeatSuggestion[] = [];
  const hns = [...new Set(rows.map((a) => a.hn as string))];
  const [{ data: others }, { data: presets }] = await Promise.all([
    db.from("appointments").select("id, hn, purpose_id, purpose_text, appoint_date, status").in("hn", hns).neq("status", "cancelled"),
    db.from("appointment_purposes").select("id, default_days"),
  ]);
  const all = (others ?? []) as Slim[];
  const days = new Map(((presets ?? []) as { id: string; default_days: number | null }[]).map((p) => [p.id, p.default_days]));
  for (const a of rows) {
    const mine = all.filter((o) => o.hn === a.hn && o.id !== a.id && samePurpose(o, a));
    if (mine.some((o) => o.appoint_date > today && OPEN_STATUSES.includes(o.status as never))) continue;
    const prev = mine.filter((o) => o.appoint_date < a.appoint_date).sort((x, y) => y.appoint_date.localeCompare(x.appoint_date))[0];
    const interval = repeatInterval({ thisDate: a.appoint_date, prevDate: prev?.appoint_date ?? null, presetDays: a.purpose_id ? days.get(a.purpose_id) ?? null : null });
    if (interval) out.push({ appointment: a, interval, date: repeatDate(a.appoint_date, interval.days) });
  }
  return out;
}

/** ปุ่มนัดซ้ำที่กดเองบนนัดใด ๆ — ใช้ระยะที่ลงนัดนี้ไว้ล่วงหน้าได้ด้วย */
export async function repeatSuggestionFor(id: string): Promise<RepeatSuggestion | null> {
  const db = supabaseAdmin();
  const { data } = await db.from("appointments").select("*").eq("id", id).maybeSingle();
  const a = data as (Appointment & { created_at?: string }) | null;
  if (!a) return null;
  const [{ data: prevRows }, preset] = await Promise.all([
    a.hn ? db.from("appointments").select("id, hn, purpose_id, purpose_text, appoint_date, status").eq("hn", a.hn).neq("status", "cancelled").lt("appoint_date", a.appoint_date).order("appoint_date", { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
    a.purpose_id ? db.from("appointment_purposes").select("default_days").eq("id", a.purpose_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const prev = ((prevRows ?? []) as Slim[]).find((o) => samePurpose(o, a));
  const interval = repeatInterval({
    thisDate: a.appoint_date, prevDate: prev?.appoint_date ?? null,
    presetDays: (preset.data as { default_days: number | null } | null)?.default_days ?? null,
    createdDate: a.created_at ? bangkokToday(Date.parse(a.created_at)) : null, allowBooked: true,
  });
  return interval ? { appointment: a, interval, date: repeatDate(a.appoint_date, interval.days) } : null;
}

/** จัดการแล้ว (ลงนัดใหม่ หรือเลือกไม่ต้องนัด) — popup หายทุกเครื่อง */
export async function markRepeatHandled(id: string, staffId: string, outcome: "booked" | "none") {
  await supabaseAdmin().from("appointments").update({ repeat_prompted_at: new Date().toISOString() }).eq("id", id);
  await logAppointmentEvent(id, "repeat_handled", "staff", { staffId, detail: { outcome } });
}
