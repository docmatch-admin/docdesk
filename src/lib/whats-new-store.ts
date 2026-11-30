import { supabaseAdmin } from "./supabase/admin";
import { latestWhatsNewId } from "./whats-new";

export interface WhatsNewState { seen: number | null; lastOpenDay: string | null }

/** null = อ่านไม่ได้ (เช่น ยังไม่ได้รัน migration 070) → ไม่เด้ง กันเด้งทุกครั้งที่โหลดหน้า · ยังไม่มีแถว = ผู้ใช้ใหม่ */
export async function loadWhatsNewState(userId: string): Promise<WhatsNewState | null> {
  const { data, error } = await supabaseAdmin().from("user_preferences").select("whats_new_seen, last_open_day").eq("user_id", userId).maybeSingle();
  if (error) return null;
  if (!data) return { seen: null, lastOpenDay: null };
  const d = data as { whats_new_seen: number | null; last_open_day: string | null };
  return { seen: d.whats_new_seen ?? null, lastOpenDay: d.last_open_day ?? null };
}

/** เปิดแอปครั้งแรกของวัน (บันทึกวันละครั้ง) · read = อ่านอัปเดตแล้ว (ปิดหน้าต่าง) */
export async function markWhatsNew(userId: string, today: string, read: boolean) {
  const patch: Record<string, unknown> = { user_id: userId, last_open_day: today };
  if (read) patch.whats_new_seen = latestWhatsNewId();
  const { error } = await supabaseAdmin().from("user_preferences").upsert(patch, { onConflict: "user_id" });
  if (error) throw error;
}
