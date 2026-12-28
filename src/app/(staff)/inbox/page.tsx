import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth";
import { INBOX_PAGE, inboxList } from "@/lib/inbox-list";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { InboxClient, type FirstList } from "./inbox-client";

/** รายการแชทหน้าแรก ส่งมากับหน้าเลย (มือถือไม่ต้องรอหน้าเสร็จแล้วค่อยขอรายการอีกรอบ) · client ของผู้ใช้: RLS เดิม · พลาด = หน้าเว็บขอเอง */
async function firstList(meId: string): Promise<FirstList> {
  const key = randomUUID();
  try {
    const db = await supabaseServer();
    return { key, list: await inboxList(db as never, supabaseAdmin() as never, { filter: "all", q: "", tags: [], cursor: null, limit: INBOX_PAGE, meId }) };
  } catch (e) {
    console.error("inbox first list failed", e instanceof Error ? e.message : e);
    return { key, list: null };
  }
}

export default async function InboxPage() {
  const me = await getStaffContext();
  if (!me) redirect("/login");
  // ห้องยาเข้าได้เฉพาะหน้านัดหมาย
  if (me.role === "pharmacy") redirect("/appointments");
  // ไม่ await: โครงหน้าขึ้นก่อน รายการตามมาในคำตอบเดียวกัน
  return <InboxClient first={firstList(me.id)} me={{ id: me.id, role: me.role as "admin" | "agent", displayName: me.displayName, canViewSensitive: me.canViewSensitive, sensitiveAcked: me.sensitiveAcked }} />;
}
