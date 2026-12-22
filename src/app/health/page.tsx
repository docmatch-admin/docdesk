import type { Metadata } from "next";
import { HealthApp } from "./app";

export const metadata: Metadata = { title: "สมุดสุขภาพ", robots: { index: false, follow: false } };

/**
 * สมุดสุขภาพของคนไข้ (LIFF จากริชเมนู LINE) · ยา ความดัน น้ำตาล วัคซีน ประวัติจากคลินิก
 * ?s=meds|bp|sugar|history|me|appts|labs|vaccines เปิดหน้านั้นเลย · ?demo=1 ข้อมูลตัวอย่าง (เฉพาะตอนพัฒนา)
 */
export default async function HealthPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const demo = process.env.NODE_ENV === "development" && q.demo === "1";
  return (
    <>
      {/* โหลด LIFF SDK และต่อสาย LINE พร้อมกับตัวหน้า ไม่ต้องรอหน้าโหลดเสร็จก่อน */}
      <link rel="preload" as="script" href="https://static.line-scdn.net/liff/edge/2/sdk.js" />
      <link rel="preconnect" href="https://api.line.me" />
      <HealthApp liffId={process.env.NEXT_PUBLIC_LINE_HEALTH_LIFF_ID ?? ""} demo={demo} />
    </>
  );
}
