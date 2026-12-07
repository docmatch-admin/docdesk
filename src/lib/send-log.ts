import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "./supabase/admin";

/**
 * บันทึกการส่งข้อความออกทุกช่องทาง (send_log · migration 077)
 * ยังไม่ได้รัน 077 = บันทึกไม่ได้ ไม่ทำให้การส่งล้ม (คืน null)
 */
export interface SendLogRow {
  conversation_id: string;
  channel: string;
  kind: "text" | "media";
  sender_type: "staff" | "ai";
  sender_id?: string | null;
  status: "sent" | "failed";
  error?: string | null;
  body_th?: string | null;
  skip_translate?: boolean;
  duration_ms?: number | null;
  message_id?: string | null;
}

/** ข้อความที่ส่งไม่สำเร็จ แสดงในห้องแชทพร้อมปุ่มส่งอีกครั้ง */
export interface FailedSend {
  id: string;
  created_at: string;
  kind: "text" | "media";
  sender_type: "staff" | "ai";
  error: string | null;
  body_th: string | null;
}
const FAILED_COLUMNS = "id, created_at, kind, sender_type, error, body_th";
/** เก่ากว่านี้ไม่แสดงในแชทแล้ว (ยังค้นใน send_log ได้) */
const SHOW_FAILED_MS = 3 * 24 * 60 * 60 * 1000;

export async function logSend(row: SendLogRow, db: SupabaseClient = supabaseAdmin()): Promise<FailedSend | null> {
  try {
    const { data, error } = await db.from("send_log").insert({
      ...row,
      error: row.error ? row.error.slice(0, 500) : null,
      body_th: row.status === "failed" ? row.body_th ?? null : null,
    }).select(FAILED_COLUMNS).single();
    if (error) { console.error("send log failed", error.code ?? error.message); return null; }
    return data as FailedSend;
  } catch (e) {
    console.error("send log failed", e instanceof Error ? e.message : e);
    return null;
  }
}

/** สาเหตุที่อ่านเข้าใจ ไม่มี token หรือรายละเอียดยาวเกิน */
export function sendErrorText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.replace(/access_token=[^&\s"]+/g, "access_token=***").slice(0, 500);
}

/** แนบแถว failed ไปกับ error ให้ route ส่งกลับหน้าเว็บได้ โดยไม่เปลี่ยนชนิดของ error (route ยังแยก LineQuotaError ได้) */
const failedOfError = new WeakMap<object, FailedSend>();
export function attachFailed(e: unknown, failed: FailedSend | null) {
  if (failed && e && typeof e === "object") failedOfError.set(e, failed);
}
export function failedOf(e: unknown): FailedSend | null {
  return e && typeof e === "object" ? failedOfError.get(e) ?? null : null;
}

/** ข้อความที่ส่งไม่สำเร็จและยังไม่ได้ส่งอีกครั้ง ของแชทนี้ (ใหม่สุดท้าย) */
export async function failedSends(conversationId: string, now = Date.now(), db: SupabaseClient = supabaseAdmin()): Promise<FailedSend[]> {
  const { data, error } = await db.from("send_log").select(FAILED_COLUMNS)
    .eq("conversation_id", conversationId).eq("kind", "text").eq("status", "failed").is("resolved_at", null)
    .gte("created_at", new Date(now - SHOW_FAILED_MS).toISOString())
    .order("created_at", { ascending: true }).limit(20);
  if (error) return [];
  return (data ?? []) as FailedSend[];
}

/** แถว failed ที่จะส่งอีกครั้ง (ยังไม่ถูกส่งซ้ำโดยเครื่องอื่น) */
export async function claimFailedSend(id: string, db: SupabaseClient = supabaseAdmin()) {
  // ตั้ง resolved_at ก่อนส่ง: กดพร้อมกันสองเครื่อง ส่งได้ครั้งเดียว
  const { data } = await db.from("send_log").update({ resolved_at: new Date().toISOString() })
    .eq("id", id).eq("status", "failed").is("resolved_at", null)
    .select("id, conversation_id, kind, body_th, skip_translate").maybeSingle();
  return data as { id: string; conversation_id: string; kind: string; body_th: string | null; skip_translate: boolean } | null;
}

export async function finishFailedSend(id: string, ok: boolean, db: SupabaseClient = supabaseAdmin()) {
  await db.from("send_log").update({ status: ok ? "resent" : "superseded" }).eq("id", id);
}

/** ส่งอีกครั้งไม่ได้เพราะเหตุอื่น (เช่น ไม่มีสิทธิ์) คืนแถวให้กดใหม่ได้ */
export async function releaseFailedSend(id: string, db: SupabaseClient = supabaseAdmin()) {
  await db.from("send_log").update({ resolved_at: null }).eq("id", id).eq("status", "failed");
}
