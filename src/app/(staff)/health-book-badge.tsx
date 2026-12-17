"use client";

import { useEffect, useState } from "react";
import { everyVisible, sharedJson } from "@/lib/visible-poll";

/** badge ที่เมนูสมุดสุขภาพ: visit วันนี้ที่รอบันทึกยา · โหลดเองหลังหน้าแสดงแล้ว (ไม่ถ่วงการเปิดหน้า) · บันทึกแล้วหน้าสมุดส่ง event มาให้นับใหม่ */
export function HealthBookBadge() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const refresh = () => { sharedJson<{ wait?: number }>("/api/health-book/staff?counts=1").then((j) => typeof j?.wait === "number" && setN(j.wait)); };
    refresh();
    const stop = everyVisible(refresh, 10 * 60_000);
    window.addEventListener("docdesk:hb-changed", refresh);
    return () => { stop(); window.removeEventListener("docdesk:hb-changed", refresh); };
  }, []);
  if (!n) return null;
  return <span className="badge nav-count" aria-label={`รอบันทึกยา ${n}`} title={`รอบันทึกยา ${n}`}>{n}</span>;
}
