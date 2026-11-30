import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth";
import { DepositsClient } from "./deposits-client";

/** ใบรับเงินมัดจำ (โอนจอง): เจ้าหน้าที่ที่อ่านแชทได้ (ไม่รวมห้องยา) */
export default async function DepositsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await getStaffContext();
  if (!me || me.role === "pharmacy") redirect("/appointments");
  const sp = await searchParams;
  return <DepositsClient isAdmin={me.role === "admin"} initialId={sp.id ?? null} />;
}
