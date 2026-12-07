"use client";

import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { everyVisible, sharedJson } from "@/lib/visible-poll";

type Counts = { mustCall: number; reschedule: number; total: number };

/** badge "ต้องโทร + ขอเลื่อน" ที่เมนู layout ไม่วาดใหม่ตอนเปลี่ยนหน้า จึงอัปเดตเองเมื่อนัดเปลี่ยน */
export function AppointmentBadge({ initial, channel = "appointment-badge" }: { initial: Counts; channel?: string }) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [c, setC] = useState(initial);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      // รวมหลายการเปลี่ยนแปลงติดกันเป็นครั้งเดียว
      timer = setTimeout(() => {
        sharedJson<{ counts?: typeof initial }>("/api/appointments?counts=1").then((j) => j?.counts && setC(j.counts));
      }, 1_000);
    };
    const ch = sb.channel(channel)
      .on("postgres_changes", { event: "*", schema: "public", table: "appointments" }, refresh)
      .subscribe();
    // วันเปลี่ยน รายการต้องโทรเปลี่ยนแม้ไม่มีใครแก้นัด
    const stop = everyVisible(refresh, 10 * 60_000);
    return () => { sb.removeChannel(ch); stop(); if (timer) clearTimeout(timer); };
  }, [sb, channel]);

  if (!c.total) return null;
  return <span className="badge red nav-count" aria-label={`ต้องโทร ${c.mustCall} ขอเลื่อน ${c.reschedule}`} title={`ต้องโทร ${c.mustCall} · ขอเลื่อน ${c.reschedule}`}>{c.total}</span>;
}
