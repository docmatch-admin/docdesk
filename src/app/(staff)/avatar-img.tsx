"use client";

import { useState } from "react";

/**
 * รูปโปรไฟล์ลูกค้า: โหลดเมื่อเลื่อนมาถึง (lazy) · โหลดไม่ได้ (URL หมดอายุ/เน็ตหลุด) แสดงตัวอักษรแรกของชื่อแทน
 * span = ใช้ในบรรทัดเดียวกับข้อความ (การ์ดลูกค้า)
 */
export function AvatarImg({ url, name, className, size, span }: { url?: string | null; name?: string | null; className: string; size: number; span?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (url && failed !== url) {
    return <img className={className} src={url} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(url)} />;
  }
  const initial = (name ?? "").trim().charAt(0) || "?";
  return span ? <span className={className} aria-hidden="true">{initial}</span> : <div className={className}>{initial}</div>;
}
