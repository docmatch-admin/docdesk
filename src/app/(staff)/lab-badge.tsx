"use client";

import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { everyVisible, sharedJson } from "@/lib/visible-poll";

/** badge "ต้องจัดการ" ที่เมนูผลแล็บ: อัปเดตเองเมื่อตาราง lab_results เปลี่ยน · dot = จุดแดงบนปุ่มเมนูมือถือ */
export function LabBadge({ initial, channel = "lab-badge", dot = false }: { initial: number; channel?: string; dot?: boolean }) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [n, setN] = useState(initial);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        sharedJson<{ todo?: number }>("/api/lab-results?counts=1").then((j) => typeof j?.todo === "number" && setN(j.todo));
      }, 1_000);
    };
    const ch = sb.channel(channel).on("postgres_changes", { event: "*", schema: "public", table: "lab_results" }, refresh).subscribe();
    const stop = everyVisible(refresh, 10 * 60_000);
    return () => { sb.removeChannel(ch); stop(); if (timer) clearTimeout(timer); };
  }, [sb, channel]);

  if (!n) return null;
  if (dot) return <span className="mnav-dot" aria-label={`ผลแล็บที่ต้องจัดการ ${n}`} title={`ผลแล็บที่ต้องจัดการ ${n}`} />;
  return <span className="badge nav-count lab-badge" aria-label={`ผลแล็บที่ต้องจัดการ ${n}`} title={`ต้องจัดการ ${n}`}>{n}</span>;
}
