"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { DepositLinkSuggestion } from "@/lib/conversation-appointments";

const MOBILE_QUERY = "(max-width: 899px)";
const subscribeMobile = (cb: () => void) => {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
/** จอมือถือ (≤899px) · server = false (เดสก์ท็อป) */
export const useIsMobile = () =>
  useSyncExternalStore(subscribeMobile, () => window.matchMedia(MOBILE_QUERY).matches, () => false);
import { deliveryState, DELIVERY_LABEL, thaiShortDate, timeShort, type Appointment } from "@/lib/appointment-rules";
import { Icon } from "../icons";
import type { SideGroup } from "./appointments-side-view";

/** แท็บห้องแชทบนมือถือ: แชท · ข้อมูลลูกค้า (= กล่องขวาของจอใหญ่ทั้งกล่อง ไม่แยกนัด/งาน/คอมเมนต์ซ้ำ) */
export type MobileTab = "chat" | "info";
export interface ApptSummary {
  count: number; next: Appointment | null; dates: string[];
  /** นัดที่สร้างล่าสุด (ทุกสถานะ) ใช้ซ่อนคำขอจองจากเว็บที่ทำนัดไปแล้ว แม้เลื่อนวัน/ยกเลิกภายหลัง */
  latestCreatedAt: string | null;
  /** คนไข้หลักที่ผูกกับแชทนี้ (ไม่มี = ยังไม่ผูก HN) ใช้ในหัวกล่องข้อมูลลูกค้า */
  patient?: { hn: string; name: string | null; phone: string | null; role: "patient" | "relative" } | null;
  /** ใบเสร็จหักมัดจำแล้ว HN ในใบเสร็จยังไม่ผูกกับแชท → แนะนำแอดมินผูก */
  linkSuggestions?: DepositLinkSuggestion[];
}

/** นัดที่ยังไม่ถึงของทุก HN ที่ผูกกับแชทนี้ · นัดถัดไป = ใกล้สุด */
export function summarize(groups: SideGroup[], linkSuggestions: DepositLinkSuggestion[] = []): ApptSummary {
  const upcoming = groups.flatMap((g) => g.upcoming).filter((a) => !a.series_done && a.status !== "cancelled");
  upcoming.sort((a, b) => (a.appoint_date + a.time_start).localeCompare(b.appoint_date + b.time_start));
  const created = groups.flatMap((g) => [...g.upcoming, ...g.past]).map((a) => a.created_at ?? "").filter(Boolean).sort();
  // คนไข้หลัก: HN ที่ตั้งเป็นหลัก > ของตัวเอง > HN แรก
  const linked = groups.filter((g) => g.hn);
  const main = linked.find((g) => g.primary) ?? linked.find((g) => g.role === "patient") ?? linked[0];
  const patient = main?.hn ? { hn: main.hn, name: main.name, phone: main.phone ?? null, role: main.role } : null;
  return { count: upcoming.length, next: upcoming[0] ?? null, dates: [...new Set(upcoming.map((a) => a.appoint_date))], latestCreatedAt: created.at(-1) ?? null, patient, linkSuggestions };
}

export function MobileChatTabs({ tab, onTab, appointments, tasks, notes }: {
  tab: MobileTab; onTab: (t: MobileTab) => void; appointments: number; tasks: number; notes: number;
}) {
  // จุดแดง = มีงานค้างหรือคอมเมนต์ในข้อมูลลูกค้า · นัดแสดงในแถบนัดถัดไปอยู่แล้ว
  const alert = tasks > 0 || notes > 0;
  const hint = [appointments > 0 ? `นัด ${appointments}` : "", tasks > 0 ? `งาน ${tasks}` : "", notes > 0 ? `คอมเมนต์ ${notes}` : ""].filter(Boolean).join(" · ");
  return (
    <div className="mtabs" role="tablist" aria-label="ส่วนของแชท">
      <button type="button" role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "on" : ""} onClick={() => onTab("chat")}>แชท</button>
      <button type="button" role="tab" aria-selected={tab === "info"} className={tab === "info" ? "on" : ""} onClick={() => onTab("info")}
        title={hint || undefined}>
        ข้อมูลลูกค้า{alert && <span className="mtab-dot" aria-label={hint} />}
      </button>
    </div>
  );
}

/**
 * มือถือ: ตอนพิมพ์ (คีย์บอร์ดขึ้น) ล็อกหน้าแชทให้พอดีพื้นที่ที่เห็นจริง (visualViewport) และซ่อนส่วนเสริม
 * <html data-typing> + --app-h / --vv-top ใช้ใน CSS · iOS ไม่ย่อหน้าเว็บเองเวลาคีย์บอร์ดขึ้น จึงต้องคำนวณเอง
 */
export function useMobileTyping(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    const vv = window.visualViewport;
    const mq = window.matchMedia("(max-width: 899px)");
    const typing = () => {
      const el = document.activeElement;
      return mq.matches && !!el && el.closest(".composer") !== null && (el.tagName === "TEXTAREA" || el.tagName === "INPUT");
    };
    let lastH = 0;
    let lastTop = -1;
    const apply = () => {
      const on = typing();
      if (vv) {
        const h = Math.round(vv.height);
        const top = Math.round(vv.offsetTop);
        if (h !== lastH) root.style.setProperty("--app-h", `${h}px`);
        if (top !== lastTop) root.style.setProperty("--vv-top", `${top}px`);
        // คีย์บอร์ดขึ้น (พื้นที่หด): รายการข้อความเลื่อนไปข้อความล่าสุด ไม่ให้ฟองสุดท้ายถูกตัด
        if (on && lastH && h < lastH) {
          const list = document.querySelector<HTMLElement>(".chat > .messages");
          if (list) list.scrollTop = list.scrollHeight;
        }
        lastH = h; lastTop = top;
      }
      root.toggleAttribute("data-typing", on);
      // iOS เลื่อนหน้าเว็บเองตอนแตะช่องพิมพ์ แม้ body เป็น overflow:hidden → ดึงกลับ หัวแชทจะได้ไม่หลุดจอ
      if (on && (window.scrollY || document.scrollingElement?.scrollTop)) window.scrollTo(0, 0);
    };
    // รวมหลาย event ในเฟรมเดียว (เร็ว ไม่กระตุก)
    let raf = 0;
    const update = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; apply(); }); };
    // คีย์บอร์ด iOS ค่อย ๆ เลื่อนขึ้น (~0.3–0.5 วิ) และไม่ส่ง resize ทุกช่วง → ตามค่าทุกเฟรมช่วงสั้น ๆ หลังโฟกัสเปลี่ยน
    let follow = 0;
    const track = (ms = 700) => {
      cancelAnimationFrame(follow);
      const end = performance.now() + ms;
      const step = () => { apply(); if (performance.now() < end) follow = requestAnimationFrame(step); };
      follow = requestAnimationFrame(step);
    };
    // focusout เกิดก่อน focus ไปที่อื่น รอให้ activeElement เปลี่ยนก่อน
    const onFocusIn = () => { apply(); track(); };
    const onFocusOut = () => setTimeout(() => { apply(); track(); }, 0);
    apply();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("scroll", update, { passive: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(follow);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("scroll", update);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      root.removeAttribute("data-typing");
      root.style.removeProperty("--app-h");
      root.style.removeProperty("--vv-top");
    };
  }, [active]);
}

const STRIP_STATE: Record<string, string> = { confirmed: "ok", reschedule: "warn", failed: "bad", no_chat: "bad" };

export function NextAppointmentStrip({ next, blurred, onOpen }: { next: Appointment; blurred: boolean; onOpen: () => void }) {
  const state = deliveryState(next);
  const label = state === "failed" || state === "no_chat" ? "ต้องโทร" : DELIVERY_LABEL[state];
  return (
    <button type="button" className={`next-appt ${blurred ? "sensitive-blur" : ""}`} onClick={onOpen} aria-label="ดูนัดของแชทนี้">
      <Icon name="calendar" size={20} />
      <span className="next-appt-text">
        <b>นัดถัดไป</b> {thaiShortDate(next.appoint_date).replace(/ \d{2}$/, "")} · {timeShort(next)}{next.purpose_text ? ` · ${next.purpose_text}` : ""}
      </span>
      {label && <span className={`next-appt-state ${STRIP_STATE[state] ?? ""}`}>{label}</span>}
    </button>
  );
}
