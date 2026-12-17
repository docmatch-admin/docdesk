import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth";
import { BookClient } from "./book-client";

/** สมุดของคนไข้ตาม HN · ทุก role (ห้องยาไม่มีปุ่มเปิดแชท) */
export default async function PatientBookPage({ params, searchParams }: { params: Promise<{ hn: string }>; searchParams: Promise<{ vn?: string }> }) {
  const me = await getStaffContext();
  if (!me) redirect("/login");
  const [{ hn }, sp] = await Promise.all([params, searchParams]);
  return <BookClient hn={hn} focusVn={sp.vn ?? null} canChat={me.role !== "pharmacy"} />;
}
