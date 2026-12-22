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
  return <HealthApp liffId={process.env.NEXT_PUBLIC_LINE_HEALTH_LIFF_ID ?? ""} demo={demo} />;
}
