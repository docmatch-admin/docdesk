"use client";

import { useEffect, useState } from "react";
import { quotaBanner, quotaBannerHidden, type QuotaState } from "@/lib/line-usage-rules";
import { useOpenChatChannel } from "@/lib/open-chat";
import { everyVisible } from "@/lib/visible-poll";

const POLL_MS = 10 * 60_000;

/** แถบเหลือง (ใช้ ≥ 80%) / แดง (หมด) บนทุกหน้า ยกเว้นตอนเปิดแชทช่องทางอื่นที่ไม่ใช้โควตา LINE · server อ่านจาก LINE อย่างมากชั่วโมงละครั้ง */
export function QuotaBanner() {
  const [state, setState] = useState<QuotaState | null>(null);

  const channel = useOpenChatChannel();

  useEffect(() => {
    const load = () => fetch("/api/line/quota-state").then(async (r) => { if (r.ok) setState(await r.json()); }).catch(() => {});
    load();
    return everyVisible(load, POLL_MS);
  }, []);

  const b = state ? quotaBanner(state) : null;
  if (!b || quotaBannerHidden(channel)) return null;
  return <div className={`quota-banner ${b.tone}`} role={b.tone === "out" ? "alert" : "status"}>{b.tone === "out" ? "⛔" : "⚠️"} {b.text}</div>;
}
