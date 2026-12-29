import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth";
import { HealthBookListClient } from "./list-client";

/** สมุดสุขภาพ: ทุก role (ห้องยาบันทึกยาได้) */
export default async function HealthBookPage({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string; q?: string; sort?: string; dir?: string; date?: string; nolink?: string }> }) {
  const me = await getStaffContext();
  if (!me) redirect("/login");
  const sp = await searchParams;
  return <HealthBookListClient initialTab={sp.tab ?? null} initial={{ page: sp.page, q: sp.q, sort: sp.sort, dir: sp.dir, date: sp.date, nolink: sp.nolink }} canChat={me.role !== "pharmacy"} />;
}
