import type { ChannelType } from "./types";
import { supabaseAdmin } from "./supabase/admin";

/**
 * รูปโปรไฟล์ลูกค้า: เก็บสำเนาไว้ใน Supabase Storage (bucket สาธารณะ ชื่อไฟล์เป็น id ของ contact เดาไม่ได้)
 * URL ของ LINE/Meta หมดอายุและโหลดช้า หน้าแชทจึงโหลดจากที่เก็บของเราแทน รีเฟรชเมื่อเกิน 7 วัน
 * ?v= ใน URL = เวลาที่เก็บ (ใช้ตัดสินอายุ และทำให้เบราว์เซอร์โหลดรูปใหม่เมื่อเปลี่ยน)
 */
export const AVATAR_BUCKET = "avatars";
export const AVATAR_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;

export function isStoredAvatar(url: string | null | undefined): boolean {
  return !!url && url.includes(`/storage/v1/object/public/${AVATAR_BUCKET}/`);
}

/** อายุของรูปที่เก็บไว้ (ms) · ไม่ใช่รูปที่เก็บไว้ = null */
export function storedAvatarAge(url: string | null | undefined, now = Date.now()): number | null {
  if (!isStoredAvatar(url)) return null;
  const v = Number(/[?&]v=(\d+)/.exec(url as string)?.[1]);
  return v > 0 ? now - v : Infinity;
}

export const avatarNeedsRefresh = (url: string | null | undefined, now = Date.now()) =>
  (storedAvatarAge(url, now) ?? Infinity) >= AVATAR_MAX_AGE_MS;

/** เรียกหลังตอบ webhook แล้ว (after) พลาดก็แค่ใช้ URL เดิมต่อ ไม่กระทบข้อความ */
export async function refreshAvatar(channelType: ChannelType, externalId: string, sourceUrl: string | undefined, now = Date.now()): Promise<void> {
  if (!sourceUrl || !/^https:\/\//.test(sourceUrl)) return;
  try {
    const db = supabaseAdmin();
    const { data: channel } = await db.from("channels").select("id").eq("type", channelType).eq("enabled", true).order("created_at").limit(1).maybeSingle();
    if (!channel) return;
    const { data: contact } = await db.from("contacts").select("id, avatar_url").eq("channel_id", channel.id).eq("external_id", externalId).maybeSingle();
    if (!contact || !avatarNeedsRefresh(contact.avatar_url as string | null, now)) return;

    // LINE: ขอรูปขนาดเล็ก (200×200) ก่อน ไม่ได้ค่อยใช้รูปเต็ม
    const sources = channelType === "line" ? [`${sourceUrl}/large`, sourceUrl] : [sourceUrl];
    let got: { bytes: Uint8Array; type: string } | null = null;
    for (const src of sources) {
      const res = await fetch(src, { signal: AbortSignal.timeout(5_000) }).catch(() => null);
      const type = res?.headers.get("content-type") ?? "";
      if (!res?.ok || !type.startsWith("image/")) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length && bytes.length <= MAX_BYTES) { got = { bytes, type }; break; }
    }
    if (!got) return;
    const { bytes, type } = got;

    const path = `${contact.id}`;
    const upload = () => db.storage.from(AVATAR_BUCKET).upload(path, bytes, { contentType: type, upsert: true, cacheControl: "604800" });
    let { error } = await upload();
    if (error && /bucket not found|not found/i.test(error.message)) {
      // ยังไม่ได้รัน migration 077: สร้าง bucket เอง
      await db.storage.createBucket(AVATAR_BUCKET, { public: true, fileSizeLimit: MAX_BYTES });
      ({ error } = await upload());
    }
    if (error) { console.error("avatar upload failed", error.message); return; }
    const { data } = db.storage.from(AVATAR_BUCKET).getPublicUrl(path);
    await db.from("contacts").update({ avatar_url: `${data.publicUrl}?v=${now}` }).eq("id", contact.id);
  } catch (e) {
    console.error("avatar refresh failed", e instanceof Error ? e.message : e);
  }
}
