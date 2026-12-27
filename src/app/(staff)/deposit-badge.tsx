"use client";

import { useEffect, useState } from "react";
import { everyVisible, sharedJson } from "@/lib/visible-poll";

/** badge ที่เมนูเงินมัดจำ: เลยวันนัดแล้วยังไม่หัก/คืน · โหลดเองหลังหน้าแสดงแล้ว · แก้มัดจำแล้วหน้ามัดจำส่ง event มาให้นับใหม่ */
export function DepositBadge() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const refresh = () => { sharedJson<{ overdue?: number }>("/api/deposits?counts=1").then((j) => typeof j?.overdue === "number" && setN(j.overdue)); };
    refresh();
    const stop = everyVisible(refresh, 10 * 60_000);
    window.addEventListener("docdesk:deposit-changed", refresh);
    return () => { stop(); window.removeEventListener("docdesk:deposit-changed", refresh); };
  }, []);
  if (!n) return null;
  return <span className="badge red nav-count" aria-label={`มัดจำเลยวันนัด ${n}`} title={`เลยวันนัด ยังไม่หัก/คืน ${n}`}>{n}</span>;
}
