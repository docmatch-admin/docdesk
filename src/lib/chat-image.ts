import { callModel } from "./ai";
import { cleanReading, IMAGE_KINDS, IMAGE_SYSTEM, IMAGE_WINDOW_MS, MAX_IMAGES, type ImageKind, type ImageReading } from "./chat-image-rules";
import { detectImageType } from "./media";
import { CHAT_BUCKET, downloadFile } from "./media-store";
import { supabaseAdmin } from "./supabase/admin";

export interface ImageMsg { id: string; direction: string; created_at: string; media_type?: string | null; media_path?: string | null }
export interface MessageReading extends ImageReading { messageId: string }

const READ_TIMEOUT_MS = 15_000;

const withTimeout = <T>(p: Promise<T>) => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("read image timeout")), READ_TIMEOUT_MS); })])
    .finally(() => clearTimeout(timer));
};

/**
 * อ่านรูปล่าสุดของลูกค้าไม่เกิน 3 รูปใน 24 ชั่วโมง รูปละครั้งเดียว (เก็บผลไว้)
 * ผู้เรียกต้องตรวจแล้วว่าไม่ใช่แชทลับ และ mayReadImages ผ่าน · อ่านไม่ได้ = ข้ามรูปนั้น ร่างคำตอบต่อได้
 */
export async function readChatImages(msgs: ImageMsg[], now: number): Promise<MessageReading[]> {
  const pick = msgs
    .filter((m) => m.direction === "in" && m.media_type === "image" && m.media_path && now - Date.parse(m.created_at) < IMAGE_WINDOW_MS)
    .slice(-MAX_IMAGES);
  if (!pick.length) return [];
  const db = supabaseAdmin();
  // ยังไม่รัน migration 095: data เป็น null อ่านใหม่ทุกครั้งแทน
  const { data } = await db.from("message_image_readings").select("message_id, kind, content").in("message_id", pick.map((m) => m.id));
  const cached = new Map(((data ?? []) as { message_id: string; kind: string; content: string }[]).map((r) => [r.message_id, r]));

  const results = await Promise.all(pick.map(async (m): Promise<MessageReading | null> => {
    const hit = cached.get(m.id);
    if (hit) return { messageId: m.id, kind: IMAGE_KINDS.includes(hit.kind as ImageKind) ? (hit.kind as ImageKind) : "other", content: hit.content };
    try {
      const reading = await withTimeout((async () => {
        const img = await downloadFile(CHAT_BUCKET, m.media_path as string);
        return cleanReading(await callModel<unknown>({
          task: "draft", system: IMAGE_SYSTEM, user: "อ่านรูปนี้", temperature: 0,
          images: [{ data: img, mime: `image/${detectImageType(img) ?? "jpeg"}` }],
        }));
      })());
      const { error } = await db.from("message_image_readings")
        .upsert({ message_id: m.id, kind: reading.kind, content: reading.content }, { onConflict: "message_id" });
      if (error) console.error("save image reading (migration 095?)", error.message);
      return { messageId: m.id, ...reading };
    } catch (e) {
      console.error("read chat image failed", e instanceof Error ? e.message : e);
      return null;
    }
  }));
  return results.filter((r): r is MessageReading => !!r);
}
