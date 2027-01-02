"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import s from "./health.module.css";
import { toEnglish, usageToEnglish, type HealthLang } from "@/lib/health-i18n";
import { PointsScreen, type PointsCode, type PointsData } from "./points";
import { Btn, CHead, Card, Icon, Level, LEVEL_COLOR, Logo, Nav, Seg, Status, Switch, Tile, Top, type NavTab, type Tone } from "./ui";
import { VitalChart, type VitalChartData } from "./vital-chart";
import { BigMeds, BigRow, LookPicker, PackMeds, SkyMeds, SkyVital, type HomeLayout } from "./home-looks";
import type { DrugLook, UnitKind } from "@/lib/drug-look-rules";
import { refillText } from "@/lib/refill-rules";
import { spreadX, type VitalRange } from "@/lib/vitals-chart";
import { mealText, normalizeDrugName, shortHn, thLongDate, thMonthYear, thShortDate, SLOT_PRESETS } from "@/lib/health-book-rules";
import { thaiFullDate } from "@/lib/appointment-rules";

// ---------------------------------------------------------------------------
// ชนิดข้อมูลจาก /api/health-book
// ---------------------------------------------------------------------------
type Level = "ok" | "high" | "veryHigh" | "low";
type LabLevel = "ok" | "high" | "veryHigh" | "low" | "abn";
interface Person { subject: string; name: string; sub: string; hn: string | null; initial: string; self: boolean; relation: string }
interface Prefs { activeSubject: string | null; homeCards: { id: "meds" | "lab" | "appt" | "bp" | "sugar" | "vaccine" | "labtrend"; on: boolean }[]; textSize: "normal" | "large"; theme: "system" | "light" | "dark"; reminders: boolean; lang: HealthLang; layout?: HomeLayout }
interface DoseItem { medId: string; name: string; dose: string | null; taken: boolean; takenAt: string | null; look?: DrugLook | null; unit?: UnitKind | null }
interface Slot { time: string; label: string; meal: "before" | "after" | null; items: DoseItem[]; state: "done" | "now" | "next"; doneAt: string | null }
interface Vital { id: string; kind: "bp" | "sugar"; sys: number | null; dia: number | null; pulse: number | null; glucose: number | null; meal: "before" | "after" | null; at: string; source: string; level: Level; label: string; mine: boolean }
interface Home {
  trends?: TrendRow[];
  people: Person[]; prefs: Prefs; active: Person | null; body?: { heightCm: number | null; estimate: number | null }; isNew: boolean; today?: string; clock?: string; slots?: Slot[]; takenCount?: number; doseCount?: number;
  hasMeds?: boolean; bp?: Vital | null; sugar?: Vital | null; vaccine?: { name: string; doseNo: number; due: string } | null;
  lab?: { id: string; date: string; isNew: boolean; watch: number; watchLevel?: LabLevel } | null; appt?: { date: string; time: string; purpose: string } | null;
  points?: { balance: number; expires: string; soon: boolean } | null;
  /** ยาประจำใกล้หมด และยังไม่มีนัดก่อนยาหมด */
  refill?: { endDate: string; daysLeft: number; names: string[] } | null;
  /** คลินิกเปิดส่งเตือนกินยาทาง LINE แล้ว */
  remindOn?: boolean;
  /** เส้น 7 วันของแบบท้องฟ้า */
  week?: { bp: { values: number[]; band: [number, number] }; sugar: { values: number[]; band: [number, number] } } | null;
}
interface ApptView { id: string; who: string; hn: string | null; purpose: string; date: string; time: string; instructions: string | null; status: "scheduled" | "confirmed" | "reschedule_requested"; request: { date: string; time: string } | null }
interface BookReq { id: string; who: string; purpose: string; date: string; time: string }
interface ApptData { today: string; appointments: ApptView[]; requests?: BookReq[]; multi: boolean }
interface BookOptions { people: { subject: string; name: string }[]; purposes: { id: string; name: string }[]; days: { date: string; slots: { id: string; label: string; start: string; end: string }[] }[] }
interface ResOptions { appointmentId: string; days: { date: string; slots: { id: string; label: string; start: string; end: string }[] }[] }
interface Med { course?: boolean; changeAsked?: boolean; id: string; name: string; dose: string | null; times: string[]; meal: "before" | "after" | null; startDate: string; endDate: string | null; source: "clinic" | "self"; remind: boolean; dueToday: boolean; method: string | null; note: string | null; prn: boolean; altDay: boolean; usage: string; how: string; usedToday: string[] }
interface ClinicDrug { vn: string; icode: string; name: string; visitDate: string; endDate: string | null; usage: string | null; note: string | null; known: boolean; requested: boolean; course: boolean }
interface MedsData { subject: string; today: string; clock: string; slots: Slot[]; meds: Med[]; clinic?: ClinicDrug[]; remindOn?: boolean }
interface VitalsData extends VitalChartData { subject: string; recent: Vital[] }
interface Vax { id: string; name: string; doseNo: number; doseTotal: number | null; givenOn: string; nextDue: string | null; place: string | null; source: "clinic" | "self" }
interface VaxData { subject: string; today: string; next: { name: string; doseNo: number; due: string } | null; groups: { name: string; doses: Vax[] }[] }
interface HItem { kind: "visit" | "lab" | "ekg" | "vaccine"; id: string; date: string; title: string; sub: string; flag: string | null }
interface Appt { date: string; time: string; purpose: string | null }
interface HistData { subject: string; kind: string; items: HItem[]; nextBefore: string | null; appointment: Appt | null }
interface VisitData { vn: string; date: string; time: string | null; doctor: string | null; diagnosis: string | null; bp: string | null; weight: number | null; bmi: number | null; temp: number | null; drugs: { id: string; name: string; usage: string }[]; labs: { id: string; date: string }[]; ekgs?: { id: string; date: string }[]; appointment: Appt | null }
interface EkgData { id: string; date: string; reading: "normal" | "see_doctor"; note: string | null }
interface LabData { id: string; orderDate: string | null; resultDate: string; lab: string; values: { name: string; text: string; unit: string; ref: string; level: LabLevel; section: string; std: boolean; prev: { date: string; text: string }[]; canTrend: boolean }[]; advice?: LabAdvice[]; held?: boolean; reading?: boolean }
interface LabAdvice { tone: "vaccine" | "doctor" | "good" | "info"; text: string; en: string; vaccine?: "hbv" | "hav" }
interface TrendRow { name: string; unit: string; text: string; level: LabLevel; series: number[] }
interface TrendData { name: string; unit: string; ref: string; points: { date: string; text: string; value: number; level: LabLevel }[] }

type Api = <T>(action: string, body?: Record<string, unknown>) => Promise<T>;

// ---------------------------------------------------------------------------
// LIFF
// ---------------------------------------------------------------------------
const LIFF_SDK = "https://static.line-scdn.net/liff/edge/2/sdk.js";
// หน้าแรกครั้งล่าสุดเก็บในเครื่อง: เปิดสมุดแล้วเห็นทันที แล้วค่อยอัปเดตจากเซิร์ฟเวอร์ · ใช้เฉพาะของวันเดียวกัน (ยาวันนี้เปลี่ยนทุกวัน)
const HOME_CACHE = "hb-home";
const bkkToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function readHomeCache(): { home: Home; sub: string | null } | null {
  try {
    const c = JSON.parse(localStorage.getItem(HOME_CACHE) ?? "null") as { v?: number; home?: Home; sub?: string | null } | null;
    return c?.v === 1 && c.home?.active && c.home.today === bkkToday() ? { home: c.home, sub: c.sub ?? null } : null;
  } catch { return null; }
}
const writeHomeCache = (home: Home, sub: string | null) => { try { localStorage.setItem(HOME_CACHE, JSON.stringify({ v: 1, home, sub })); } catch { /* ไม่มีที่เก็บ */ } };
const dropHomeCache = () => { try { localStorage.removeItem(HOME_CACHE); } catch { /* ไม่มีที่เก็บ */ } };
interface Liff {
  init(o: { liffId: string }): Promise<void>; isLoggedIn(): boolean; login(o?: { redirectUri?: string }): void; getIDToken(): string | null;
  isInClient(): boolean; openWindow(o: { url: string; external: boolean }): void; closeWindow(): void; getProfile(): Promise<{ displayName: string }>;
  getDecodedIDToken(): { sub?: string } | null;
}
const win = () => window as unknown as { liff?: Liff };
function loadSdk(): Promise<Liff> {
  if (win().liff) return Promise.resolve(win().liff!);
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = LIFF_SDK; el.async = true;
    el.onload = () => { const l = win().liff; if (l) resolve(l); else reject(new Error("sdk")); };
    el.onerror = () => reject(new Error("sdk"));
    document.head.appendChild(el);
  });
}
class ApiError extends Error { status: number; constructor(m: string, st: number) { super(m); this.status = st; } }

// ---------------------------------------------------------------------------
// เวลา/วันที่
// ---------------------------------------------------------------------------
const TZ = "Asia/Bangkok";
const clockOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const WD_FULL = ["วันอาทิตย์", "วันจันทร์", "วันอังคาร", "วันพุธ", "วันพฤหัสบดี", "วันศุกร์", "วันเสาร์"];
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
function whenText(iso: string, today: string) {
  const d = dayOf(iso);
  const t = clockOf(iso);
  if (d === today) return `วันนี้ ${t}`;
  if (d === addDays(today, -1)) return `เมื่อวาน ${t}`;
  return `${thShortDate(d, today)} ${t}`;
}
const toLocalInput = (iso: string) => `${dayOf(iso)}T${clockOf(iso)}`;
const fromLocalInput = (v: string) => new Date(`${v}:00+07:00`).toISOString();

// ---------------------------------------------------------------------------
// แอป
// ---------------------------------------------------------------------------
type Screen =
  | { n: "home" } | { n: "homeEdit" } | { n: "meds" } | { n: "medAdd" } | { n: "vitals"; kind: "bp" | "sugar" } | { n: "history" }
  | { n: "visit"; vn: string } | { n: "lab"; id: string } | { n: "ekg"; id: string } | { n: "vaccines" } | { n: "vaccineAdd" } | { n: "me" } | { n: "familyAdd" } | { n: "appts"; book?: string } | { n: "labs" } | { n: "trend"; name: string; unit: string } | { n: "points" };
const TAB_OF: Record<Screen["n"], NavTab | "none" | null> = { trend: "history", points: "me", appts: "none", labs: "history", home: "home", homeEdit: null, meds: "meds", medAdd: null, vitals: "vitals", history: "history", visit: "history", lab: "history", ekg: "history", vaccines: "history", vaccineAdd: null, me: "me", familyAdd: null };

const TEXT_ATTRS = ["aria-label", "placeholder", "title", "alt"] as const;
/** แปลข้อความและ attribute ใต้ root เป็นอังกฤษ ตามที่ React วาดและอัปเดต (ภาษาไทยเดิมอยู่ในโค้ด) */
function useEnglishDom(ref: { current: HTMLElement | null }, on: boolean) {
  useEffect(() => {
    const root = ref.current;
    if (!on || !root) return;
    const inUsage = (n: Node) => !!(n.parentElement?.closest("[data-usage]"));
    const textOf = (n: Text) => { const v = inUsage(n) ? usageToEnglish(n.data) : toEnglish(n.data); if (v !== n.data) n.data = v; };
    const attrsOf = (el: Element) => { for (const a of TEXT_ATTRS) { const v = el.getAttribute(a); if (v) { const e = toEnglish(v); if (e !== v) el.setAttribute(a, e); } } };
    const walk = (node: Node) => {
      if (node.nodeType === 3) return textOf(node as Text);
      if (node.nodeType !== 1) return;
      const el = node as Element;
      if (el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
      if (el.closest("[data-usage]")) return el.childNodes.forEach(walk);
      attrsOf(el);
      el.childNodes.forEach(walk);
    };
    walk(root);
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "characterData") textOf(m.target as Text);
        else if (m.type === "attributes") attrsOf(m.target as Element);
        else m.addedNodes.forEach(walk);
      }
    });
    mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...TEXT_ATTRS] });
    return () => mo.disconnect();
  }, [ref, on]);
}
/** กรอบนอกสุดของแอป: ภาษาอังกฤษ = แปลทั้งหน้า · เปลี่ยนภาษาแล้ววาดใหม่ทั้งหมด (key) */
function Root({ lang, className, children }: { lang: HealthLang; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEnglishDom(ref, lang === "en");
  return <div key={lang} ref={ref} lang={lang} className={className}>{children}</div>;
}

export function HealthApp({ liffId, demo }: { liffId: string; demo: boolean }) {
  const liffRef = useRef<Liff | null>(null);
  // ระหว่างแสดงหน้าแรกจากเครื่อง LIFF อาจยังไม่พร้อม: คำสั่งที่กดรอ LIFF ก่อน
  const liffWait = useRef<{ p: Promise<void>; done: () => void } | null>(null);
  if (!liffWait.current) { let done = () => {}; const p = new Promise<void>((r) => { done = r; }); liffWait.current = { p, done }; }
  const [boot, setBoot] = useState<"loading" | "ready" | { error: string }>("loading");
  const [home, setHome] = useState<Home | null>(null);
  const [stack, setStack] = useState<Screen[]>([{ n: "home" }]);
  const [sheet, setSheet] = useState<null | "switch" | "link" | "profile">(null);
  const [toast, setToast] = useState<string | null>(null);
  const [theme, setTheme] = useState<Prefs["theme"]>("system");
  const [size, setSize] = useState<Prefs["textSize"]>("large");
  const [lang, setLangState] = useState<HealthLang>("th");
  // ภาษา = ภาษาที่ตั้งไว้ในแชท (มาจากเซิร์ฟเวอร์ใน prefs) · เก็บในเครื่องไว้แค่ให้หน้ากำลังโหลดเป็นภาษาเดิม
  const keepLang = useCallback((l: HealthLang) => { setLangState(l); try { localStorage.setItem("hb-lang", l); } catch { /* ไม่มีที่เก็บ */ } }, []);
  const screen = stack[stack.length - 1];

  const api: Api = useCallback(async <T,>(action: string, body: Record<string, unknown> = {}) => {
    if (demo) return (await import("./demo")).demoApi(action, body) as Promise<T>;
    if (!liffRef.current) await liffWait.current!.p;
    const idToken = liffRef.current?.getIDToken();
    if (!idToken) throw new ApiError("กรุณาเปิดจาก LINE อีกครั้ง", 401);
    const res = await fetch("/api/health-book", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, idToken, ...body }) }).catch(() => null);
    if (!res) throw new ApiError("เชื่อมต่อไม่ได้ ลองใหม่อีกครั้ง", 0);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError((j as { error?: string }).error ?? "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง", res.status);
    return j as T;
  }, [demo]);

  const flash = useCallback((m: string) => { setToast(m); window.setTimeout(() => setToast(null), 2600); }, []);
  const fail = useCallback((e: unknown) => flash(e instanceof Error ? e.message : "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง"), [flash]);

  const loadHome = useCallback(async (subject?: string) => {
    const h = await api<Home>("home", subject ? { subject } : {});
    setHome(h);
    if (!demo && h.active) writeHomeCache(h, liffRef.current?.getDecodedIDToken()?.sub ?? null); else dropHomeCache();
    setTheme(h.prefs.theme); setSize(h.prefs.textSize); keepLang(h.prefs.lang);
    try { localStorage.setItem("hb-look", JSON.stringify({ theme: h.prefs.theme, size: h.prefs.textSize })); } catch { /* ไม่มีที่เก็บ */ }
    return h;
  }, [api, demo]);

  // เปิดแอป: LIFF → หน้าแรก (ธีม/ขนาดอักษรครั้งก่อนจากเครื่อง ไม่ต้องรอเซิร์ฟเวอร์)
  useEffect(() => {
    try {
      const look = JSON.parse(localStorage.getItem("hb-look") ?? "null") as { theme?: Prefs["theme"]; size?: Prefs["textSize"] } | null;
      if (look?.theme) setTheme(look.theme);
      if (look?.size) setSize(look.size);
    } catch { /* ไม่มีที่เก็บ */ }
    try { const l = localStorage.getItem("hb-lang"); if (l === "th" || l === "en") setLangState(l); } catch { /* ไม่มีที่เก็บ */ }
    // ?s= ตรง หรือมาจาก LIFF (liff.state="?s=appts") ก่อน SDK พาไปหน้าจริง
    const sp = new URLSearchParams(location.search);
    const ls = new URLSearchParams((sp.get("liff.state") ?? "").replace(/^[^?]*\?/, ""));
    const q = sp.get("s") ?? ls.get("s");
    // ?lab=<id> จากการ์ดผลแล็บใน LINE: เปิดผลฉบับนั้น (สลับไปเป็นคนในครอบครัวที่เป็นเจ้าของผลก่อน)
    const labId = demo ? null : (sp.get("lab") ?? ls.get("lab"));
    // ?ekg=<id> จากการ์ดผล EKG ใน LINE
    const ekgId = demo ? null : (sp.get("ekg") ?? ls.get("ekg"));
    const startAt: Screen | null = q === "meds" ? { n: "meds" } : q === "bp" ? { n: "vitals", kind: "bp" } : q === "sugar" ? { n: "vitals", kind: "sugar" } : q === "history" ? { n: "history" } : q === "me" ? { n: "me" } : q === "appts" ? { n: "appts" } : q === "labs" ? { n: "labs" } : q === "vaccines" ? { n: "vaccines" } : q === "points" ? { n: "points" } : null;
    // มีหน้าแรกของวันนี้ในเครื่อง → แสดงเลย ไม่ต้องรอ LINE และเซิร์ฟเวอร์
    const cached = demo ? null : readHomeCache();
    if (cached) { setHome(cached.home); if (startAt) setStack([startAt]); setBoot("ready"); }
    (async () => {
      try {
        if (!demo) {
          if (!liffId) { setBoot({ error: "ยังไม่ได้ตั้งค่าสมุดสุขภาพ กรุณาติดต่อคลินิก" }); return; }
          const liff = await loadSdk();
          await liff.init({ liffId });
          if (!liff.isLoggedIn()) { dropHomeCache(); liff.login({ redirectUri: location.href }); return; }
          liffRef.current = liff;
          liffWait.current!.done();
          // บัญชี LINE คนละคนกับที่เก็บไว้: ไม่แสดงของคนเดิม
          const sub = liff.getDecodedIDToken()?.sub ?? null;
          if (cached && cached.sub && sub && cached.sub !== sub) { dropHomeCache(); setHome(null); setBoot("loading"); }
        }
        if (labId) {
          const own = await api<{ subject: string }>("labOwner", { id: labId }).catch(() => null);
          if (!own) {
            // ไม่ใช่ผลของบัญชีนี้/ยังไม่ผูก: เปิดหน้าผลแล็บแบบเดิม (ตรวจสิทธิ์เอง)
            const old = process.env.NEXT_PUBLIC_LINE_LIFF_ID;
            if (old) { location.replace(`https://liff.line.me/${old}?id=${encodeURIComponent(labId)}`); return; }
            await loadHome(); setBoot("ready"); flash("ไม่พบผลนี้"); return;
          }
          await loadHome(own.subject);
          setStack([{ n: "lab", id: labId }]);
          setBoot("ready");
          return;
        }
        if (ekgId) {
          const own = await api<{ subject: string }>("ekgOwner", { id: ekgId }).catch(() => null);
          await loadHome(own?.subject);
          if (own) setStack([{ n: "ekg", id: ekgId }]);
          setBoot("ready");
          if (!own) flash("ไม่พบผลนี้");
          return;
        }
        await loadHome();
        if (startAt && !cached) setStack([startAt]);
        setBoot("ready");
      } catch (e) {
        // แสดงจากเครื่องอยู่แล้ว: อัปเดตไม่ได้ก็ใช้ของเดิมต่อ
        if (cached && liffRef.current) { flash(e instanceof ApiError ? e.message : "อัปเดตไม่สำเร็จ ข้อมูลอาจไม่ล่าสุด"); return; }
        setBoot({ error: e instanceof ApiError ? e.message : "เปิดผ่าน LINE ไม่สำเร็จ กรุณาเปิดจากแอป LINE อีกครั้ง" });
      }
    })();
  }, [demo, liffId, loadHome, flash, api]);

  // ปุ่มย้อนกลับของเครื่อง: ย้อนหน้าในแอป
  const push = useCallback((sc: Screen) => { history.pushState({ hb: 1 }, ""); setStack((st) => [...st, sc]); window.scrollTo(0, 0); }, []);
  const back = useCallback(() => { if (stack.length > 1) history.back(); }, [stack.length]);
  useEffect(() => {
    const onPop = () => { setSheet(null); setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const tab = useCallback((t: NavTab) => {
    const sc: Screen = t === "home" ? { n: "home" } : t === "meds" ? { n: "meds" } : t === "vitals" ? { n: "vitals", kind: "bp" } : t === "history" ? { n: "history" } : { n: "me" };
    setStack([sc]); window.scrollTo(0, 0);
    if (t === "home") loadHome(home?.active?.subject).catch(fail);
  }, [fail, home?.active?.subject, loadHome]);

  const subject = home?.active?.subject ?? "";
  const savePrefs = useCallback(async (p: Partial<Prefs>) => {
    if (p.theme) setTheme(p.theme);
    if (p.textSize) setSize(p.textSize);
    if (p.lang) keepLang(p.lang);
    if (p.layout) setHome((h) => (h ? { ...h, prefs: { ...h.prefs, layout: p.layout } } : h));
    try {
      const prefs = await api<Prefs>("prefs", p as Record<string, unknown>);
      setHome((h) => (h ? { ...h, prefs } : h));
      keepLang(prefs.lang);
      localStorage.setItem("hb-look", JSON.stringify({ theme: prefs.theme, size: prefs.textSize }));
    } catch (e) { fail(e); }
  }, [api, fail, keepLang]);
  const switchTo = useCallback(async (sub: string) => {
    setSheet(null);
    try { await api("prefs", { activeSubject: sub }); await loadHome(sub); } catch (e) { fail(e); }
  }, [api, fail, loadHome]);

  const look: HomeLayout = home?.prefs.layout ?? "classic";
  const rootCls = [s.root, look === "pack" ? s.lookPack : look === "sky" ? s.lookSky : look === "big" ? s.lookBig : "", theme === "dark" ? s.dark : theme === "system" ? s.system : "", size === "normal" ? s.small : ""].join(" ");
  if (boot === "loading") return <Root lang={lang} className={rootCls}><div className={s.center}><Logo big /><span>กำลังเปิดสมุดสุขภาพ…</span></div></Root>;
  if (typeof boot === "object") return <Root lang={lang} className={rootCls}><div className={s.center}><Logo big /><span>{boot.error}</span></div></Root>;
  if (!home) return null;

  const ctx: Ctx = { api, subject, home, push, back, flash, fail, loadHome, setSheet, savePrefs, liff: liffRef.current, demo, lang, setLang: (l: HealthLang) => { void savePrefs({ lang: l }); } };
  let body: ReactNode;
  if (home.isNew || !home.active) body = <Onboard ctx={ctx} />;
  else switch (screen.n) {
    case "home": body = <HomeScreen ctx={ctx} />; break;
    case "homeEdit": body = <HomeEdit ctx={ctx} />; break;
    case "meds": body = <MedsScreen key={subject} ctx={ctx} />; break;
    case "medAdd": body = <MedAdd ctx={ctx} />; break;
    case "vitals": body = <VitalsScreen key={subject + screen.kind} ctx={ctx} kind={screen.kind} setKind={(k) => setStack((st) => [...st.slice(0, -1), { n: "vitals", kind: k }])} />; break;
    case "history": body = <HistoryScreen key={subject} ctx={ctx} />; break;
    case "visit": body = <VisitScreen ctx={ctx} vn={screen.vn} />; break;
    case "lab": body = <LabScreen ctx={ctx} id={screen.id} />; break;
    case "ekg": body = <EkgScreen ctx={ctx} id={screen.id} />; break;
    case "trend": body = <TrendScreen ctx={ctx} name={screen.name} unit={screen.unit} />; break;
    case "vaccines": body = <VaccinesScreen key={subject} ctx={ctx} />; break;
    case "vaccineAdd": body = <VaccineAdd ctx={ctx} />; break;
    case "me": body = <MeScreen ctx={ctx} />; break;
    case "points": body = <PointsLoad key={subject} ctx={ctx} />; break;
    case "familyAdd": body = <FamilyAdd ctx={ctx} />; break;
    case "appts": body = <ApptsScreen ctx={ctx} bookFor={screen.book} />; break;
    case "labs": body = <HistoryScreen key={subject + "lab"} ctx={ctx} initialKind="lab" />; break;
  }
  const navTab = home.isNew ? null : TAB_OF[screen.n];
  return (
    <Root lang={lang} className={rootCls}>
      <div className={s.page}>{body}</div>
      {navTab ? <Nav active={navTab === "none" ? null : navTab} go={tab} /> : null}
      {sheet === "switch" ? (
        <>
          <div className={s.sheetBg} onClick={() => setSheet(null)} />
          <div className={s.sheet} role="dialog" aria-label="ดูสมุดสุขภาพของ">
            <div className={s.grab} />
            <h2>ดูสมุดสุขภาพของ</h2>
            <div className={s.rows}>
              {home.people.map((p) => <PersonRow key={p.subject} p={p} current={p.subject === subject} onClick={() => switchTo(p.subject)} />)}
              <AddFamilyRow onClick={() => { setSheet(null); push({ n: "familyAdd" }); }} />
            </div>
          </div>
        </>
      ) : null}
      {sheet === "link" ? (
        <InfoSheet title="เชื่อมกับประวัติคลินิก" onClose={() => setSheet(null)}>
          <p style={{ margin: "4px 0 16px", lineHeight: 1.6 }}>ส่งรหัส 6 ตัวบนใบนัดมาในแชทของคลินิก หรือแจ้งเจ้าหน้าที่ที่เคาน์เตอร์ให้ผูกบัญชี LINE นี้ ผูกแล้วยา วัคซีน และผลแล็บจากคลินิกจะขึ้นในสมุดเอง</p>
          <Btn onClick={() => { setSheet(null); liffRef.current?.closeWindow(); }}>กลับไปที่แชท</Btn>
        </InfoSheet>
      ) : null}
      {sheet === "profile" && home.active ? (
        <InfoSheet title="ข้อมูลส่วนตัว" onClose={() => setSheet(null)}>
          <div className={s.rows}>
            <div className={s.kv}><span>ชื่อ</span><b>{home.active.name}</b></div>
            {home.active.hn ? <div className={s.kv}><span>HN</span><b>{shortHn(home.active.hn)}</b></div> : null}
          </div>
          <HeightField ctx={ctx} subject={home.active.subject} body={home.body} />
          <p className={`${s.sm} ${s.muted}`} style={{ margin: "12px 0 0" }}>ต้องการแก้ชื่อหรือเบอร์โทร แจ้งเจ้าหน้าที่ทางแชทได้เลย</p>
        </InfoSheet>
      ) : null}
      {toast ? <div className={s.toast} role="status">{toast}</div> : null}
    </Root>
  );
}

interface Ctx {
  api: Api; subject: string; home: Home; push: (s: Screen) => void; back: () => void; flash: (m: string) => void; fail: (e: unknown) => void;
  loadHome: (subject?: string) => Promise<Home>; setSheet: (v: null | "switch" | "link" | "profile") => void; savePrefs: (p: Partial<Prefs>) => Promise<void>; liff: Liff | null; demo: boolean; lang: HealthLang; setLang: (l: HealthLang) => void;
}

function InfoSheet({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <>
      <div className={s.sheetBg} onClick={onClose} />
      <div className={s.sheet} role="dialog" aria-label={title}><div className={s.grab} /><h2>{title}</h2>{children}</div>
    </>
  );
}

function PersonRow({ p, current, onClick }: { p: Person; current: boolean; onClick: () => void }) {
  return (
    <button type="button" className={s.rowlink} onClick={onClick} style={{ minHeight: 56 }}>
      <span className={`${s.avatar} ${current ? s.avatarOn : ""}`}>{p.initial}</span>
      <span className={s.grow}><b>{p.name}</b><small>{p.sub}</small></span>
      {current ? <span style={{ fontSize: 15, fontWeight: 600, color: "var(--lk)" }}>กำลังดู</span> : <Icon n="chev" color="var(--q)" />}
    </button>
  );
}
function AddFamilyRow({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={s.rowlink} onClick={onClick} style={{ minHeight: 54, color: "var(--lk)", fontWeight: 600, gap: 10 }}>
      <Icon n="plus" color="var(--lk)" w={2.4} />เพิ่มคนในครอบครัว
    </button>
  );
}

function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): [T | null, (v: T) => void, string | null] {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fn().then((d) => live && setData(d)).catch((e) => live && setErr(e instanceof Error ? e.message : "โหลดไม่สำเร็จ"));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return [data, setData, err];
}
const Loading = ({ err }: { err?: string | null }) => err ? <div className={s.empty}>{err}</div> : <><div className={s.skel} /><div className={s.skel} /></>;

/** ช่องวันที่: แสดง วว/ดด/ปป (พ.ศ.) ทุกเครื่อง · แตะแล้วเปิดตัวเลือกวันที่ของเครื่อง */
function DateField({ id, label, value, onChange, min, max, placeholder = "ไม่กำหนด" }: { id: string; label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; placeholder?: string }) {
  const shown = value ? thShortDate(value) : "";
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      <div className={s.dateField}>
        <div className={s.input} aria-hidden="true">{shown ? <span className={s.num}>{shown}</span> : <span className={s.ph}>{placeholder}</span>}<Icon n="cal" size={18} color="var(--m)" w={1.8} /></div>
        <input id={id} type="date" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// เข้าใช้ครั้งแรก
// ---------------------------------------------------------------------------
function Onboard({ ctx }: { ctx: Ctx }) {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  useEffect(() => { ctx.liff?.getProfile().then((p) => setName(p.displayName)).catch(() => {}); }, [ctx.liff]);
  const start = async (link: boolean) => {
    setBusy(true);
    try {
      const { subject } = await ctx.api<{ subject: string }>("start", { displayName: name });
      await ctx.loadHome(subject);
      if (link) ctx.setSheet("link");
    } catch (e) { ctx.fail(e); setBusy(false); }
  };
  const feat = (n: string, tone: Tone, t: string, sub: string) => (
    <div className={s.feat}><Tile n={n} tone={tone} size={40} icon={22} /><div><div style={{ fontWeight: 600 }}>{t}</div><div className={`${s.sm} ${s.muted}`}>{sub}</div></div></div>
  );
  return (
    <>
      <main className={s.onb}>
        <Logo big />
        <h1>สมุดสุขภาพ</h1>
        <p className={s.muted} style={{ margin: "0 0 16px" }}>ของคุณและคนในครอบครัว ในแอป LINE</p>
        {feat("pill", "med", "เตือนกินยา", "ข้อความเตือนตามเวลา กดบันทึกได้ในแชท")}
        {feat("heart", "bp", "ความดันและน้ำตาล", "บันทึกเองที่บ้าน ดูแนวโน้มย้อนหลัง")}
        {feat("syringe", "vac", "วัคซีนและผลแล็บ", "ข้อมูลจากคลินิกขึ้นให้อัตโนมัติ")}
      </main>
      <div className={s.onbFoot}>
        {name ? <div className={`${s.sm} ${s.muted}`} style={{ textAlign: "center", marginBottom: 4 }}>เข้าใช้ด้วยบัญชี LINE: {name}</div> : null}
        <Btn disabled={busy} onClick={() => start(false)}>เริ่มใช้งาน</Btn>
        <Btn sec disabled={busy} onClick={() => start(true)}>เชื่อมกับประวัติคลินิก</Btn>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// หน้าแรก
// ---------------------------------------------------------------------------
function HeadActions({ ctx }: { ctx: Ctx }) {
  return (
      <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
      {ctx.home.points ? <button type="button" className={s.ptsChip} aria-label={`แต้มสุขภาพ ${ctx.home.points.balance} แต้ม`} onClick={() => ctx.push({ n: "points" })}>
        <Icon n="star" size={18} color="var(--pts)" w={2.2} /><b>{ctx.home.points.balance.toLocaleString("en-US")}</b>{ctx.home.points.soon && ctx.home.points.balance > 0 ? <i aria-hidden="true" /> : null}
      </button> : null}
      <button type="button" aria-label="การเตือนกินยา" className={`${s.iconBtn} ${s.edge}`} onClick={() => ctx.push({ n: "meds" })}><Icon n="bell" size={24} w={1.8} /></button>
      </span>
  );
}
const HomeHead = ({ ctx }: { ctx: Ctx }) => <header className={s.head}><Logo /><HeadActions ctx={ctx} /></header>;

function SlotRow({ slot, open, onToggle, onDose, busy }: { slot: Slot; open: boolean; onToggle: () => void; onDose: (medId: string, time: string, taken: boolean) => void; busy: string | null }) {
  const sub = slot.state === "done" ? `กินครบแล้ว ${clockOf(slot.doneAt!)}`
    : open ? mealText(slot.meal) || `${slot.items.length} รายการ`
    : slot.items.length === 1 ? `${slot.items[0].name}${slot.items[0].dose ? ` ${slot.items[0].dose}` : ""}` : `${slot.items.length} รายการ ${mealText(slot.meal)}`.trim();
  return (
    <div className={`${s.trow} ${slot.state === "done" ? s.done : ""}`} onClick={onToggle} role="button" tabIndex={0} aria-expanded={open} onKeyDown={(e) => { if (e.key === "Enter") onToggle(); }}>
      <span className={s.t}>{slot.time}</span>
      <span className={`${s.mark} ${slot.state === "done" ? s.mDone : slot.state === "now" ? s.mNow : s.mNext}`}>{slot.state === "done" ? <Icon n="check" size={13} color="#fff" w={3.2} /> : null}</span>
      <div style={{ minWidth: 0 }}><div className={s.tt}>{slot.label}</div><div className={s.ts}>{sub}</div></div>
      {open ? (
        <div className={s.sub} onClick={(e) => e.stopPropagation()}>
          {slot.items.map((i) => (
            <div key={i.medId} className={s.dose}>
              <span><span className={s.dname}>{i.name}</span><span className={`${s.sm} ${s.muted}`}>{i.dose ?? ""}</span></span>
              {i.taken
                ? <button type="button" className={s.taken} disabled={busy === i.medId} onClick={() => onDose(i.medId, slot.time, false)} aria-label={`ยกเลิกกินแล้ว ${i.name}`}><Icon n="check" size={16} color="var(--med)" w={3} />กินแล้ว</button>
                : <button type="button" className={s.smallBtn} disabled={busy === i.medId} onClick={() => onDose(i.medId, slot.time, true)}>กดเมื่อกิน</button>}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function useDoses(ctx: Ctx, onChange: (m: MedsData) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const dose = async (medId: string, slot: string, taken: boolean) => {
    setBusy(medId);
    try { onChange(await ctx.api<MedsData>("dose", { medId, slot, taken })); } catch (e) { ctx.fail(e); }
    setBusy(null);
  };
  return { busy, dose };
}

function MedsCard({ ctx, slots, taken, total, onSlots }: { ctx: Ctx; slots: Slot[]; taken: number; total: number; onSlots: (m: MedsData) => void }) {
  const nowSlot = slots.find((x) => x.state === "now")?.time ?? null;
  const [open, setOpen] = useState<string | null>(nowSlot);
  useEffect(() => { setOpen(nowSlot); }, [nowSlot]);
  const { busy, dose } = useDoses(ctx, onSlots);
  return (
    <Card style={{ paddingBottom: slots.length ? 6 : 14 }}>
      <CHead n="pill" tone="med" title="ยาวันนี้" right={slots.length ? <span className={`${s.sm} ${s.muted}`}>กินแล้ว {taken} จาก {total}</span> : undefined} onClick={() => ctx.push({ n: "meds" })} />
      {slots.length ? (
        <div style={{ marginTop: 4 }}>
          {slots.map((sl) => <SlotRow key={sl.time} slot={sl} open={open === sl.time} onToggle={() => setOpen(open === sl.time ? null : sl.time)} onDose={dose} busy={busy} />)}
        </div>
      ) : (
        <>
          <div className={`${s.sm} ${s.muted}`} style={{ margin: "6px 0 12px" }}>วันนี้ไม่มียาที่ต้องกิน</div>
          <Btn sec onClick={() => ctx.push({ n: "medAdd" })}><Icon n="plus" size={18} color="var(--lk)" w={2.4} />เพิ่มยาเอง</Btn>
        </>
      )}
    </Card>
  );
}

function StatCard({ kind, v, onClick }: { kind: "bp" | "sugar"; v: Vital | null | undefined; onClick: () => void }) {
  const bp = kind === "bp";
  return (
    <button type="button" className={`${s.stat} ${bp ? s.statBp : s.statSug}`} onClick={onClick} style={{ border: 0, textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: 17 }}>
      <div className={s.lab}><Tile n={bp ? "heart" : "drop"} tone={bp ? "bp" : "sugar"} size={28} icon={16} />{bp ? "ความดัน" : "น้ำตาล"}</div>
      {v ? (
        <>
          <div className={s.val}><b>{bp ? `${v.sys}/${v.dia}` : v.glucose}</b><span>{bp ? "mmHg" : "mg/dL"}</span></div>
          <div className={s.st}><Level level={v.level} label={v.label} time={clockOf(v.at)} /></div>
        </>
      ) : <div className={s.statEmpty}>ยังไม่มีค่า กดเพื่อบันทึก</div>}
    </button>
  );
}

function MiniCard({ n, tone, title, line1, line2, onClick }: { n: string; tone: Tone; title: string; line1: string; line2: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className={s.stat} onClick={onClick} style={{ border: 0, textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: 17 }}>
      <div className={s.lab}><Tile n={n} tone={tone} size={28} icon={16} />{title}</div>
      <div style={{ fontSize: 19, fontWeight: 600, marginTop: 8, lineHeight: 1.3 }}>{line1}</div>
      <div style={{ marginTop: 4, fontSize: 15 }}>{line2}</div>
    </button>
  );
}
/** ชื่อเรียก: ตัดคำนำหน้า เอาชื่อแรก ("นาย กันต์พงษ์ สรรพวัตภาคิน" → "กันต์พงษ์") */
const firstName = (name: string) =>
  name.replace(/^\s*(นางสาว|นาง|นาย|น\.ส\.|ด\.ช\.|ด\.ญ\.|เด็กชาย|เด็กหญิง|mrs\.?|mr\.?|ms\.?|miss)\s*/i, "").trim().split(/\s+/)[0] || name;
const NewPill = ({ t }: { t: string }) => <span style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 10px", borderRadius: 12, background: "var(--al)", color: "var(--lk)", fontSize: 14, fontWeight: 600 }}>{t}</span>;

function HomeScreen({ ctx }: { ctx: Ctx }) {
  const h = ctx.home;
  const [slots, setSlots] = useState<Slot[]>(h.slots ?? []);
  useEffect(() => { setSlots(h.slots ?? []); }, [h.slots]);
  const taken = slots.reduce((n, x) => n + x.items.filter((i) => i.taken).length, 0);
  const total = slots.reduce((n, x) => n + x.items.length, 0);
  const { busy, dose } = useDoses(ctx, (m) => setSlots(m.slots));
  const [allBusy, setAllBusy] = useState(false);
  const p = h.active!;
  const fresh = !h.hasMeds && !h.bp && !h.sugar;
  const multi = h.people.length > 1;
  const today = h.today!;

  if (fresh) {
    return (
      <>
        <HomeHead ctx={ctx} />
        {multi ? <FamChips ctx={ctx} /> : null}
        <div className={s.date}><div><div className={s.greet}>สวัสดี</div><h1>คุณ{firstName(p.name)}</h1></div></div>
        {!p.hn ? (
          <button type="button" className={s.banner} onClick={() => ctx.setSheet("link")} style={{ border: 0, width: "calc(100% - 32px)", textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: 17 }}>
            <Tile n="steth" tone="clinic" size={40} icon={22} bg="var(--c)" />
            <span><b style={{ display: "block", fontWeight: 600 }}>เชื่อมกับประวัติคลินิก</b><span className={`${s.sm} ${s.muted}`}>เห็นยา วัคซีน และผลแล็บจากคลินิก</span></span>
            <Icon n="chev" color="var(--lk)" />
          </button>
        ) : null}
        <Card><CHead n="pill" tone="med" title="ยังไม่มียาในสมุด" /><div className={`${s.sm} ${s.muted}`} style={{ margin: "6px 0 12px" }}>ยาจากคลินิกจะขึ้นเองหลังรับยา</div><Btn sec onClick={() => ctx.push({ n: "medAdd" })}><Icon n="plus" size={18} color="var(--lk)" w={2.4} />เพิ่มยาเอง</Btn></Card>
        <Card><CHead n="heart" tone="bp" title="ยังไม่มีค่าความดัน" /><div className={`${s.sm} ${s.muted}`} style={{ margin: "6px 0 12px" }}>บันทึกค่าแรกเพื่อดูแนวโน้มย้อนหลัง</div><Btn sec onClick={() => ctx.push({ n: "vitals", kind: "bp" })}><Icon n="plus" size={18} color="var(--lk)" w={2.4} />บันทึกความดัน</Btn></Card>
      </>
    );
  }

  // การ์ดตามลำดับที่ตั้ง · ความดันกับน้ำตาลติดกันอยู่แถวเดียวกัน (เหลือใบเดียวเต็มแถว)
  const cards = h.prefs.homeCards.filter((c) => c.on && (c.id !== "vaccine" || h.vaccine) && (c.id !== "lab" || h.lab) && (c.id !== "appt" || h.appt) && (c.id !== "labtrend" || !!h.trends?.length));
  const mini = (id: "lab" | "appt") => id === "lab"
    ? <MiniCard key="lab" n="flask" tone="lab" title="ผลแล็บ" line1={thShortDate(h.lab!.date, today)} line2={h.lab!.watch ? <Level level={h.lab!.watchLevel ?? "high"} label={`ต้องดู ${h.lab!.watch}`} /> : h.lab!.isNew ? <NewPill t="ผลใหม่" /> : <span className={s.muted}>ผลตรวจเลือด</span>} onClick={() => ctx.push({ n: "lab", id: h.lab!.id })} />
    : <MiniCard key="appt" n="cal" tone="clinic" title="นัดครั้งต่อไป" line1={`${WD[weekdayOf(h.appt!.date)]} ${thShortDate(h.appt!.date, today)}`} line2={<span className={s.muted}>{h.appt!.time.split("–")[0]} {h.appt!.purpose}</span>} onClick={() => ctx.push({ n: "appts" })} />;
  const layout: HomeLayout = h.prefs.layout ?? "classic";
  const look = {
    slots, taken, total, busy, dose, openMeds: () => ctx.push({ n: "meds" }), addMed: () => ctx.push({ n: "medAdd" }),
    takeAll: async (items: { medId: string; time: string }[]) => {
      setAllBusy(true);
      try {
        await Promise.all(items.map((x) => ctx.api("dose", { medId: x.medId, slot: x.time, taken: true })));
        setSlots((await ctx.api<MedsData>("meds", { subject: ctx.subject })).slots);
      } catch (e) { ctx.fail(e); }
      setAllBusy(false);
    },
  };
  const refill = h.refill ? <RefillLine key="refill" r={h.refill} onBook={() => ctx.push({ n: "appts", book: "รับยาต่อเนื่อง" })} /> : null;
  const medsBlock = layout === "pack" ? <PackMeds key="meds" m={{ ...look, busy: busy ?? (allBusy ? "all" : null) }} /> : layout === "big" ? <BigMeds key="meds" m={{ ...look, busy: busy ?? (allBusy ? "all" : null) }} />
    : <MedsCard key="meds" ctx={ctx} slots={slots} taken={taken} total={total} onSlots={(m) => setSlots(m.slots)} />;
  const sky = layout === "sky";
  const skyMini = (id: "lab" | "appt") => id === "lab"
    ? <button key="lab" type="button" className={s.skyMini} onClick={() => ctx.push({ n: "lab", id: h.lab!.id })}><span>ผลแล็บ</span><b>{thShortDate(h.lab!.date, today)}</b>{h.lab!.watch ? <Level level={h.lab!.watchLevel ?? "high"} label={`ต้องดู ${h.lab!.watch}`} /> : h.lab!.isNew ? <span style={{ color: "var(--lk)", fontWeight: 600 }}>ผลใหม่</span> : <span>ผลตรวจเลือด</span>}</button>
    : <button key="appt" type="button" className={s.skyMini} onClick={() => ctx.push({ n: "appts" })}><span>นัดครั้งต่อไป</span><b>{WD[weekdayOf(h.appt!.date)]} {thShortDate(h.appt!.date, today)}</b><span>{h.appt!.time.split("–")[0]} {h.appt!.purpose}</span></button>;
  const skyVital = (kind: "bp" | "sugar") => {
    const v = kind === "bp" ? h.bp : h.sugar;
    return <SkyVital key={kind} kind={kind} title={<>{kind === "bp" ? "ความดัน" : "น้ำตาล"}{v ? <> {clockOf(v.at)}</> : null}</>} value={v ? (kind === "bp" ? `${v.sys}/${v.dia}` : v.glucose) : "–"}
      status={v ? <Level level={v.level} label={v.label} /> : <span className={s.muted}>กดเพื่อบันทึก</span>} line={h.week?.[kind]} onClick={() => ctx.push({ n: "vitals", kind })} />;
  };
  const daysTo = (d: string) => Math.round((Date.parse(d) - Date.parse(today)) / 86400_000);
  const inDays = (d: string) => { const n = daysTo(d); return n <= 0 ? "วันนี้" : `${n} วัน`; };
  const blocks: ReactNode[] = [];
  if (refill && !cards.some((c) => c.id === "meds")) blocks.push(refill);
  if (layout === "big") for (const c of cards) {
    const vital = (kind: "bp" | "sugar", v: Vital | null | undefined) => <BigRow key={kind} tone={kind} title={kind === "bp" ? "ความดัน" : "น้ำตาล"} onClick={() => ctx.push({ n: "vitals", kind })}
      sub={v ? <Level level={v.level} label={v.label} time={clockOf(v.at)} /> : "กดเพื่อบันทึก"} value={v ? (kind === "bp" ? `${v.sys}/${v.dia}` : v.glucose) : "–"} />;
    if (c.id === "meds") blocks.push(medsBlock, refill);
    else if (c.id === "bp" || c.id === "sugar") blocks.push(vital(c.id, c.id === "bp" ? h.bp : h.sugar));
    else if (c.id === "appt") blocks.push(<BigRow key="appt" tone="appt" title="นัดครั้งต่อไป" sub={<>{WD[weekdayOf(h.appt!.date)]} {thShortDate(h.appt!.date, today)} {h.appt!.time.split("–")[0]}<br />{h.appt!.purpose}</>} value={inDays(h.appt!.date)} onClick={() => ctx.push({ n: "appts" })} />);
    else if (c.id === "lab") blocks.push(<BigRow key="lab" title="ผลแล็บ" sub={thShortDate(h.lab!.date, today)} value={h.lab!.watch ? <Level level={h.lab!.watchLevel ?? "high"} label={`ต้องดู ${h.lab!.watch}`} /> : h.lab!.isNew ? "ใหม่" : "ดูผล"} onClick={() => ctx.push({ n: "lab", id: h.lab!.id })} />);
    else if (c.id === "vaccine") blocks.push(<BigRow key="vaccine" title={<>{"วัคซีน\u200b"}{h.vaccine!.name} เข็ม {h.vaccine!.doseNo}</>} sub={<>{WD[weekdayOf(h.vaccine!.due)]} {thShortDate(h.vaccine!.due, today)}</>} value={inDays(h.vaccine!.due)} onClick={() => ctx.push({ n: "vaccines" })} />);
    else if (c.id === "labtrend") for (const x of h.trends!) blocks.push(<BigRow key={x.name + x.unit} title={x.name} sub={x.unit} value={<span style={{ color: x.level === "ok" ? "inherit" : LEVEL_COLOR[x.level] }}>{x.text}</span>} onClick={() => ctx.push({ n: "trend", name: x.name, unit: x.unit })} />);
  }
  else for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (c.id === "meds") blocks.push(sky ? null : medsBlock, refill);
    else if (sky && c.id === "vaccine" && h.vaccine) {
      const days = daysTo(h.vaccine.due);
      blocks.push(<button key="vac" type="button" className={s.skyVax} onClick={() => ctx.push({ n: "vaccines" })}><span><b>{"วัคซีน\u200b"}{h.vaccine.name} เข็ม {h.vaccine.doseNo}</b>{WD[weekdayOf(h.vaccine.due)]} {thShortDate(h.vaccine.due, today)}</span><b>{days <= 0 ? "วันนี้" : `อีก ${days} วัน`}</b></button>);
    } else if (c.id === "vaccine" && h.vaccine) {
      const days = Math.round((Date.parse(h.vaccine.due) - Date.parse(today)) / 86400_000);
      blocks.push(
        <button key="vac" type="button" className={s.linkRow} onClick={() => ctx.push({ n: "vaccines" })} style={{ border: 0, width: "calc(100% - 32px)", textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: 17 }}>
          <Tile n="syringe" tone="vac" />
          <span><b style={{ display: "block", fontWeight: 600 }}>{"วัคซีน\u200b"}{h.vaccine.name} เข็ม {h.vaccine.doseNo}</b><span className={`${s.sm} ${s.muted}`}>{WD[weekdayOf(h.vaccine.due)]} {thShortDate(h.vaccine.due, today)} <b style={{ color: "var(--vac)", fontWeight: 600 }}>{days === 0 ? "วันนี้" : `อีก ${days} วัน`}</b></span></span>
          <Icon n="chev" color="var(--q)" />
        </button>,
      );
    } else if (c.id === "lab" || c.id === "appt") {
      const next = cards[i + 1];
      const pair = next && (next.id === "lab" || next.id === "appt") && next.id !== c.id;
      blocks.push(<div key={c.id + "-row"} className={s.stats}>{(sky ? skyMini : mini)(c.id)}{pair ? (sky ? skyMini : mini)(next.id as "lab" | "appt") : null}</div>);
      if (pair) i++;
    } else if (c.id === "bp" || c.id === "sugar") {
      const next = cards[i + 1];
      const pair = next && (next.id === "bp" || next.id === "sugar") && next.id !== c.id;
      blocks.push(sky ? <section key={c.id} className={s.skyVitals}>{skyVital(c.id)}{pair ? skyVital(next.id as "bp" | "sugar") : null}</section> :
        <div key={c.id} className={s.stats}>
          <StatCard kind={c.id} v={c.id === "bp" ? h.bp : h.sugar} onClick={() => ctx.push({ n: "vitals", kind: c.id as "bp" | "sugar" })} />
          {pair ? <StatCard kind={next.id as "bp" | "sugar"} v={next.id === "bp" ? h.bp : h.sugar} onClick={() => ctx.push({ n: "vitals", kind: next.id as "bp" | "sugar" })} /> : null}
        </div>,
      );
      if (pair) i++;
    } else if (c.id === "labtrend" && h.trends?.length) {
      blocks.push(
        <Card key="labtrend">
          <CHead n="flask" tone="lab" title="แนวโน้มค่าเลือด" right={<button type="button" className={s.pill} onClick={() => ctx.push({ n: "labs" })}>ดูทั้งหมด</button>} />
          <div className={s.rows}>
            {h.trends.map((t) => (
              <button key={t.name + t.unit} type="button" className={s.rowlink} style={{ minHeight: 60 }} onClick={() => ctx.push({ n: "trend", name: t.name, unit: t.unit })}>
                <span className={s.grow}><b>{t.name}</b><small className={`${s.sm} ${s.muted}`} style={{ display: "block" }}>ล่าสุด <b style={{ color: t.level === "ok" ? "inherit" : LEVEL_COLOR[t.level] }}>{t.text}</b> {t.unit}</small></span>
                <Spark values={t.series} color={LEVEL_COLOR[t.level]} />
                <Icon n="chev" color="var(--q)" />
              </button>
            ))}
          </div>
        </Card>,
      );
    }
  }
  if (sky) return (
    <>
      <SkyMeds m={{ ...look, busy: busy ?? (allBusy ? "all" : null) }} showMeds={cards.some((c) => c.id === "meds")}
        head={<><header className={s.skyHead}><img src="/health/logo-mark.png" alt="HappiWell Clinic" /><b>สมุดสุขภาพ</b><HeadActions ctx={ctx} /></header>
          {multi ? <div className={s.skyFam}>{h.people.map((x) => <button key={x.subject} type="button" aria-pressed={x.subject === ctx.subject} className={x.subject === ctx.subject ? s.skyFamOn : ""} onClick={() => ctx.setSheet("switch")}>{firstName(x.name)}</button>)}</div> : null}</>}
        title={<div>{WD_FULL[weekdayOf(today)]} {thLongDate(today)}</div>} />
      {blocks}
      <div style={{ height: 12 }} />
    </>
  );
  return (
    <>
      <HomeHead ctx={ctx} />
      {multi ? <FamChips ctx={ctx} /> : null}
      <div className={s.date}>
        <div><div className={s.greet}>{multi ? WD_FULL[weekdayOf(today)] : `สวัสดี คุณ${firstName(p.name)} ${WD_FULL[weekdayOf(today)]}`}</div><h1>{thLongDate(today)}</h1></div>
      </div>
      {blocks}
      <div style={{ height: 12 }} />
    </>
  );
}

/** ยาใกล้หมด: บรรทัดเดียวใต้ยา ขึ้นเฉพาะตอนใกล้หมดและยังไม่มีนัด */
function RefillLine({ r, onBook }: { r: NonNullable<Home["refill"]>; onBook: () => void }) {
  return (
    <section className={s.refill} aria-label="ยาใกล้หมด">
      <span><b>{r.daysLeft >= 0 ? "ยาใกล้หมด" : "ยาหมดแล้ว"} <em>{refillText(r.daysLeft)}</em></b><small>{r.names.length > 1 ? `${r.names[0]} และอีก ${r.names.length - 1} รายการ` : r.names[0]}</small></span>
      <button type="button" className={s.smallBtn} onClick={onBook}>นัดรับยา</button>
    </section>
  );
}

function FamChips({ ctx }: { ctx: Ctx }) {
  return (
    <div className={s.fam}>
      {ctx.home.people.map((p) => (
        <button key={p.subject} type="button" className={`${s.chip} ${p.subject === ctx.subject ? s.chipOn : ""}`} onClick={() => ctx.setSheet("switch")}>
          <span>{p.initial}</span>{firstName(p.name)}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ปรับแต่งหน้าแรก: เปิดปิด + ลากเรียง
// ---------------------------------------------------------------------------
const CARD_INFO = { meds: ["pill", "med", "ยาวันนี้", "ยาแต่ละมื้อและปุ่มกดเมื่อกิน"], lab: ["flask", "lab", "ผลแล็บ", "ผลล่าสุด ขึ้นป้ายเมื่อมีผลใหม่"], appt: ["cal", "clinic", "นัดครั้งต่อไป", "แสดงเมื่อมีนัด"], bp: ["heart", "bp", "ความดัน", "ค่าล่าสุด"], sugar: ["drop", "sugar", "น้ำตาล", "ค่าล่าสุด"], vaccine: ["syringe", "vac", "วัคซีนเข็มถัดไป", "แสดงเมื่อใกล้ถึงกำหนด"], labtrend: ["flask", "lab", "แนวโน้มค่าเลือด", "แสดงเมื่อมีค่าผิดปกติที่เคยตรวจมาแล้ว"] } as const;
function HomeEdit({ ctx }: { ctx: Ctx }) {
  const [cards, setCards] = useState(ctx.home.prefs.homeCards);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ i: number; y: number } | null>(null);
  const onDown = (i: number) => (e: React.PointerEvent) => { drag.current = { i, y: e.clientY }; (e.target as Element).setPointerCapture?.(e.pointerId); };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const dy = e.clientY - d.y;
    if (Math.abs(dy) < 40) return;
    const j = d.i + (dy > 0 ? 1 : -1);
    if (j < 0 || j >= cards.length) return;
    setCards((c) => { const n = [...c]; [n[d.i], n[j]] = [n[j], n[d.i]]; return n; });
    drag.current = { i: j, y: e.clientY };
  };
  const save = async () => { setBusy(true); await ctx.savePrefs({ homeCards: cards }); await ctx.loadHome(ctx.subject).catch(ctx.fail); ctx.back(); };
  return (
    <>
      <Top title="ปรับแต่งหน้าแรก" onBack={ctx.back} />
      <Card flat first>
        <div className={s.rows} onPointerMove={onMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
          {cards.map((c, i) => {
            const [n, tone, t, sub] = CARD_INFO[c.id];
            return (
              <div key={c.id} className={s.setrow} style={{ minHeight: 68 }}>
                <button type="button" className={s.grip} aria-label={`ลากเพื่อเรียงลำดับ ${t}`} onPointerDown={onDown(i)}><Icon n="grip" w={3} /></button>
                <Tile n={n} tone={tone} size={32} icon={18} />
                <span><b>{t}</b><small className={`${s.sm} ${s.muted}`} style={{ display: "block" }}>{sub}</small></span>
                <Switch on={c.on} label={`แสดง ${t}`} onChange={(v) => setCards((cs) => cs.map((x) => (x.id === c.id ? { ...x, on: v } : x)))} />
              </div>
            );
          })}
        </div>
      </Card>
      <div className={s.bottom}><div><Btn disabled={busy} onClick={save}>บันทึก</Btn></div></div>
    </>
  );
}

// ---------------------------------------------------------------------------
// ยา
// ---------------------------------------------------------------------------
function MedsScreen({ ctx }: { ctx: Ctx }) {
  const [d, setD, err] = useLoad(() => ctx.api<MedsData>("meds", { subject: ctx.subject }), [ctx.subject]);
  const remind = async (m: Med, v: boolean) => {
    setD({ ...d!, meds: d!.meds.map((x) => (x.id === m.id ? { ...x, remind: v } : x)) });
    try { await ctx.api("updateMed", { medId: m.id, remind: v }); } catch (e) { ctx.fail(e); }
  };
  // ยาใช้เมื่อมีอาการ: กด "ใช้แล้ว" ได้หลายครั้ง · กดผิดยกเลิกครั้งล่าสุดได้
  const [busyPrn, setBusyPrn] = useState<string | null>(null);
  const usePrn = async (m: Med, undo = false) => {
    setBusyPrn(m.id);
    try { setD(await ctx.api<MedsData>("usePrn", { medId: m.id, undo })); if (!undo) ctx.flash(`บันทึกแล้ว ใช้ ${m.name}`); } catch (e) { ctx.fail(e); }
    setBusyPrn(null);
  };
  // ยาจาก visit ที่ยังไม่อยู่ในสมุด: รู้วิธีกิน = เปิดเตือนได้เลย · ไม่รู้ = ขอให้เจ้าหน้าที่ใส่
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const startClinic = async (c: ClinicDrug) => {
    setBusyKey(c.vn + c.icode);
    try { setD(await ctx.api<MedsData>("startClinicMed", { subject: ctx.subject, vn: c.vn, icode: c.icode })); ctx.flash(`เปิดเตือน ${c.name} แล้ว`); } catch (e) { ctx.fail(e); }
    setBusyKey(null);
  };
  const askSetup = async (c: ClinicDrug) => {
    setBusyKey(c.vn + c.icode);
    try { setD(await ctx.api<MedsData>("requestMed", { subject: ctx.subject, kind: "setup", vn: c.vn, icode: c.icode })); ctx.flash("ส่งคำขอแล้ว เจ้าหน้าที่จะใส่วิธีกินให้"); } catch (e) { ctx.fail(e); }
    setBusyKey(null);
  };
  // ยาที่คลินิกสั่ง: ย้ายเวลาเตือนเอง (จำนวนครั้งเท่าเดิม) · ขอแก้ขนาด/จำนวนครั้งจากเจ้าหน้าที่
  const [edit, setEdit] = useState<{ m: Med; mode: "times" | "ask"; times: string[]; note: string } | null>(null);
  const saveEdit = async () => {
    if (!edit) return;
    try {
      if (edit.mode === "times") { await ctx.api("updateMed", { medId: edit.m.id, times: edit.times }); setD(await ctx.api<MedsData>("meds", { subject: ctx.subject })); ctx.flash("ย้ายเวลาเตือนแล้ว"); }
      else { setD(await ctx.api<MedsData>("requestMed", { kind: "change", medId: edit.m.id, note: edit.note })); ctx.flash("ส่งคำขอแก้วิธีกินแล้ว"); }
      setEdit(null);
    } catch (e) { ctx.fail(e); }
  };
  const scheduled = d ? d.meds.filter((m) => !m.prn) : [];
  const prn = d ? d.meds.filter((m) => m.prn) : [];
  const taken = d ? d.slots.reduce((n, x) => n + x.items.filter((i) => i.taken).length, 0) : 0;
  const total = d ? d.slots.reduce((n, x) => n + x.items.length, 0) : 0;
  const nowT = d?.slots.find((x) => x.state === "now");
  return (
    <>
      <Top title="ยาของฉัน" right={<button type="button" className={s.pill} onClick={() => ctx.push({ n: "medAdd" })}><Icon n="plus" size={18} color="var(--lk)" w={2.4} />เพิ่มยา</button>} />
      {!d ? <Loading err={err} /> : (
        <>
          {d.remindOn === false && d.meds.some((m) => m.remind) ? <div className={`${s.sm} ${s.muted}`} style={{ padding: "0 20px 8px" }}>คลินิกยังไม่เปิดส่งเตือนทาง LINE เปิดสวิตช์ไว้ได้ จะเริ่มส่งเมื่อคลินิกเปิด</div> : null}
          {total ? (
            <Card first>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><CHead n="pill" tone="med" title="วันนี้" /><span className={`${s.sm} ${s.muted}`} style={{ whiteSpace: "nowrap" }}>กินแล้ว {taken} จาก {total}</span></div>
              <div className={s.progress}><div style={{ width: `${Math.round((taken / total) * 100)}%` }} /></div>
              <div className={s.ptimes}>
                {d.slots.map((x) => <span key={x.time} style={x === nowT ? { color: "var(--med)", fontWeight: 600 } : undefined}>{x.time}{x.state === "done" ? " ✓" : x === nowT && x.time <= d.clock ? " ถึงเวลา" : ""}</span>)}
              </div>
            </Card>
          ) : null}
          {d.clinic?.length ? (
            <Card>
              <CHead n="pill" tone="med" title="ยาจากคลินิก" />
              <div className={s.rows}>
                {d.clinic.map((c) => (
                  <div key={c.vn + c.icode} className={s.medrow}>
                    <div className={s.mn}>{c.name}</div>
                    <div className={`${s.sm} ${s.muted}`}>รับยา {thShortDate(c.visitDate, d.today)}{c.endDate ? ` · ถึง ${thShortDate(c.endDate, d.today)}` : ""}</div>
                    {c.known ? <div className={s.sm} style={{ marginTop: 4 }} data-usage="">{c.usage}</div> : null}
                    {c.note ? <div className={`${s.sm} ${s.muted}`} style={{ marginTop: 2 }}>{c.note}</div> : null}
                    <div style={{ marginTop: 10 }}>
                      {c.known
                        ? <Btn disabled={busyKey === c.vn + c.icode} onClick={() => startClinic(c)}><Icon n="bell" size={18} color="currentColor" w={2} />เปิดเตือนกินยา</Btn>
                        : c.requested
                          ? <div className={`${s.sm} ${s.muted}`}>ส่งคำขอแล้ว เจ้าหน้าที่จะใส่วิธีกินและเปิดเตือนให้</div>
                          : <Btn sec disabled={busyKey === c.vn + c.icode} onClick={() => askSetup(c)}><Icon n="bell" size={18} color="currentColor" w={2} />ขอแจ้งเตือนกินยา</Btn>}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
          {scheduled.length ? (
            <Card flat>
              <div className={s.rows}>
                {scheduled.map((m) => (
                  <div key={m.id} className={s.medrow}>
                    <div className={s.mh}>
                      <div>
                        <div className={s.mn}>{m.name}</div>
                        <div className={`${s.sm} ${s.muted}`}>{m.how}</div>
                        <div className={`${s.sm} ${s.num}`} style={{ marginTop: 4, wordSpacing: 6 }}>{m.times.join(" ")}</div>
                        {m.note ? <div className={`${s.sm} ${s.muted}`} style={{ marginTop: 4 }}>{m.note}</div> : null}
                      </div>
                      <span className={s.tag}>{m.source === "clinic" ? "คลินิกสั่ง" : "บันทึกเอง"}</span>
                    </div>
                    {m.source === "clinic" ? (
                      <div className={s.medActs}>
                        <button type="button" className={s.linkbtn} onClick={() => setEdit({ m, mode: "times", times: [...m.times], note: "" })}>ย้ายเวลาเตือน</button>
                        {m.course ? null : m.changeAsked
                          ? <span className={`${s.sm} ${s.muted}`}>ส่งคำขอแก้แล้ว</span>
                          : <button type="button" className={s.linkbtn} onClick={() => setEdit({ m, mode: "ask", times: [], note: "" })}>ขอแก้วิธีกิน</button>}
                      </div>
                    ) : null}
                    <div className={s.remind}><span><Icon n="bell" size={18} color="var(--m)" w={1.8} />เตือนทาง LINE</span><Switch on={m.remind} label={`เตือนทาง LINE ${m.name}`} onChange={(v) => remind(m, v)} /></div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
          {prn.length ? (
            <Card>
              <CHead n="pill" tone="med" title="ยาใช้เมื่อมีอาการ" />
              <div className={s.rows}>
                {prn.map((m) => (
                  <div key={m.id} className={s.medrow}>
                    <div className={s.mh}>
                      <div>
                        <div className={s.mn}>{m.name}</div>
                        <div className={`${s.sm} ${s.muted}`} data-usage="">{m.usage}</div>
                        {m.note ? <div className={`${s.sm} ${s.muted}`} style={{ marginTop: 4 }}>{m.note}</div> : null}
                        <div className={s.sm} style={{ marginTop: 6 }}>{m.usedToday.length ? `วันนี้ใช้ ${m.usedToday.length} ครั้ง · ล่าสุด ${m.usedToday.at(-1)}` : "วันนี้ยังไม่ได้ใช้"}</div>
                      </div>
                      <span className={s.tag}>{m.source === "clinic" ? "คลินิกสั่ง" : "บันทึกเอง"}</span>
                    </div>
                    <div className={s.grid2} style={{ marginTop: 10 }}>
                      <Btn sec disabled={busyPrn === m.id || !m.usedToday.length} onClick={() => usePrn(m, true)}>ยกเลิกครั้งล่าสุด</Btn>
                      <Btn disabled={busyPrn === m.id} onClick={() => usePrn(m)}>ใช้แล้วตอนนี้</Btn>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
          {edit ? (
            <InfoSheet title={edit.mode === "times" ? `ย้ายเวลาเตือน · ${edit.m.name}` : `ขอแก้วิธีกิน · ${edit.m.name}`} onClose={() => setEdit(null)}>
              {edit.mode === "times" ? (
                <>
                  <div className={`${s.sm} ${s.muted}`}>วันละ {edit.m.times.length} ครั้งเท่าเดิม เลือกเวลาที่สะดวก</div>
                  {edit.times.map((t, i) => (
                    <div key={i} className={s.field}><label htmlFor={`mt${i}`}>ครั้งที่ {i + 1}</label>
                      <input id={`mt${i}`} type="time" className={`${s.input} ${s.num}`} value={t} onChange={(e) => setEdit({ ...edit, times: edit.times.map((x, j) => (j === i ? e.target.value : x)) })} /></div>
                  ))}
                </>
              ) : (
                <>
                  <div className={`${s.sm} ${s.muted}`}>ตอนนี้: <span data-usage="">{edit.m.usage}</span></div>
                  <div className={s.field}><label htmlFor="mask">วิธีกินที่แพทย์สั่งให้คุณ</label>
                    <textarea id="mask" className={s.input} rows={3} maxLength={300} placeholder="เช่น กินครั้งละครึ่งเม็ด วันละครั้งตอนเช้า" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></div>
                  <div className={`${s.sm} ${s.muted}`}>เจ้าหน้าที่จะตรวจและแก้ให้ในสมุด</div>
                </>
              )}
              <div className={s.grid2} style={{ marginTop: 12 }}>
                <Btn sec onClick={() => setEdit(null)}>ยกเลิก</Btn>
                <Btn disabled={edit.mode === "times" ? edit.times.some((t) => !t) : !edit.note.trim()} onClick={saveEdit}>{edit.mode === "times" ? "บันทึก" : "ส่งคำขอ"}</Btn>
              </div>
            </InfoSheet>
          ) : null}
          {!d.meds.length && !d.clinic?.length ? <div className={s.empty}>ยังไม่มียาในสมุด<br />ยาจากคลินิกจะขึ้นเองหลังรับยา</div> : null}
        </>
      )}
    </>
  );
}

function MedAdd({ ctx }: { ctx: Ctx }) {
  const today = ctx.home.today!;
  const [name, setName] = useState("");
  const [dose, setDose] = useState("");
  const [times, setTimes] = useState<string[]>([]);
  const [meal, setMeal] = useState<"before" | "after">("after");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState("");
  const [remind, setRemind] = useState(true);
  const [prn, setPrn] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr(null); setBusy(true);
    try {
      await ctx.api("addMed", { subject: ctx.subject, name: normalizeDrugName(name), dose, times: prn ? [] : times, meal, startDate: start, endDate: end || null, remind: !prn && remind, prn });
      ctx.flash("บันทึกยาแล้ว"); await ctx.loadHome(ctx.subject); ctx.back();
    } catch (e) { setErr(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ"); setBusy(false); }
  };
  return (
    <>
      <Top title="เพิ่มยา" onBack={ctx.back} />
      <Card first>
        <div className={s.form}>
          <div className={s.field}><label htmlFor="mname">ชื่อยา</label><input id="mname" className={`${s.input} ${s.upper}`} placeholder="เช่น METFORMIN 500 MG" value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="characters" /></div>
          <div className={s.field}><label htmlFor="mdose">ขนาดที่กิน</label><input id="mdose" className={s.input} placeholder="เช่น 1 เม็ด" value={dose} onChange={(e) => setDose(e.target.value)} /></div>
          <div className={s.setrow} style={{ minHeight: 44 }}><span style={{ fontWeight: 600 }}>ใช้เมื่อมีอาการ</span><Switch on={prn} label="ใช้เมื่อมีอาการ ไม่มีเวลากินประจำ" onChange={setPrn} /></div>
          {!prn && <div>
            <span className={s.flabel}>เวลากิน</span>
            <div className={s.grid4}>
              {SLOT_PRESETS.map((p) => {
                const on = times.includes(p.time);
                return <button key={p.time} type="button" aria-pressed={on} className={`${s.tbtn} ${on ? s.tbtnOn : ""}`} onClick={() => setTimes(on ? times.filter((t) => t !== p.time) : [...times, p.time])}><b>{p.label}</b><span>{p.time}</span></button>;
              })}
            </div>
          </div>}
          <div><span className={s.flabel}>กินตอนไหน</span><Seg items={[{ v: "before", t: "ก่อนอาหาร" }, { v: "after", t: "หลังอาหาร" }]} value={meal} onChange={setMeal} /></div>
          <div className={s.grid2}>
            <DateField id="ms" label="วันเริ่ม" value={start} onChange={(v) => setStart(v || today)} />
            <DateField id="me" label="วันสุดท้าย" value={end} min={start} onChange={setEnd} />
          </div>
          {!prn && <div className={s.setrow} style={{ borderTop: "1px solid var(--l)", paddingTop: 10, minHeight: 44 }}><span style={{ fontWeight: 600 }}>เตือนทาง LINE</span><Switch on={remind} label="เตือนทาง LINE" onChange={setRemind} /></div>}
          {err ? <div className={s.err}>{err}</div> : null}
        </div>
      </Card>
      <div className={s.bottom}><div><Btn disabled={busy} onClick={save}>บันทึกยา</Btn></div></div>
    </>
  );
}

// ---------------------------------------------------------------------------
// ความดัน / น้ำตาล
// ---------------------------------------------------------------------------
function VitalsScreen({ ctx, kind, setKind }: { ctx: Ctx; kind: "bp" | "sugar"; setKind: (k: "bp" | "sugar") => void }) {
  const today = ctx.home.today!;
  const [d, setD, err] = useLoad(() => ctx.api<VitalsData>("vitals", { subject: ctx.subject, kind, range: 7 }), [ctx.subject, kind]);
  // เปลี่ยนช่วง: กราฟเดิมค้างไว้จนข้อมูลใหม่มา · ช่วงที่เคยโหลดแล้วขึ้นทันที
  const [loading, setLoading] = useState(false);
  const kept = useRef(new Map<number, VitalsData>());
  const want = useRef<VitalRange>(7);
  const pickRange = async (r: VitalRange) => {
    if (d) kept.current.set(d.range, d);
    want.current = r;
    const hit = kept.current.get(r);
    if (hit) { setD(hit); return; }
    setLoading(true);
    try { const x = await ctx.api<VitalsData>("vitals", { subject: ctx.subject, kind, range: r }); if (want.current === r) setD(x); } catch (e) { ctx.fail(e); }
    setLoading(false);
  };
  const [a, setA] = useState(""); const [b, setB] = useState(""); const [c, setC] = useState("");
  const [meal, setMeal] = useState<"before" | "after">("before");
  const [at, setAt] = useState<string | null>(null);
  const [fe, setFe] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bp = kind === "bp";
  const save = async () => {
    setFe(null); setBusy(true);
    try {
      const body = bp ? { kind, sys: Number(a), dia: Number(b), pulse: c ? Number(c) : null } : { kind, glucose: Number(a), meal };
      setD(await ctx.api<VitalsData>("addVital", { subject: ctx.subject, ...body, range: d?.range ?? 7, at: at ? fromLocalInput(at) : undefined }));
      kept.current.clear();
      setA(""); setB(""); setC(""); setAt(null);
      ctx.flash("บันทึกแล้ว");
    } catch (e) { setFe(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ"); }
    setBusy(false);
  };
  const tabs = (
    <div className={s.seg} style={{ margin: "4px 16px 0" }}>
      {(["bp", "sugar"] as const).map((k) => {
        const on = k === kind; const col = k === "bp" ? "var(--bp)" : "var(--sug)";
        return <button key={k} type="button" aria-pressed={on} className={on ? s.segOn : ""} style={{ color: on ? col : "var(--m)" }} onClick={() => setKind(k)}><Icon n={k === "bp" ? "heart" : "drop"} size={18} color={on ? col : "var(--m)"} />{k === "bp" ? "ความดัน" : "น้ำตาล"}</button>;
      })}
    </div>
  );
  const when = (
    <div className={s.when}>
      <span><Icon n="cal" size={18} color="var(--m)" w={1.8} />{at ? <input type="datetime-local" value={at} max={toLocalInput(new Date().toISOString())} onChange={(e) => setAt(e.target.value)} aria-label="เวลาที่วัด" /> : `วันนี้ ${clockOf(new Date().toISOString())}`}</span>
      {at ? null : <button type="button" className={s.link} onClick={() => setAt(toLocalInput(new Date().toISOString()))}>เปลี่ยนเวลา</button>}
    </div>
  );
  return (
    <>
      <Top title="ค่าสุขภาพ" />
      {tabs}
      <Card>
        {bp ? (
          <div className={s.grid3}>
            <div className={s.field}><label htmlFor="sys">ตัวบน</label><input id="sys" className={`${s.input} ${s.big}`} inputMode="numeric" placeholder="120" value={a} onChange={(e) => setA(e.target.value.replace(/\D/g, "").slice(0, 3))} /></div>
            <div className={s.field}><label htmlFor="dia">ตัวล่าง</label><input id="dia" className={`${s.input} ${s.big}`} inputMode="numeric" placeholder="80" value={b} onChange={(e) => setB(e.target.value.replace(/\D/g, "").slice(0, 3))} /></div>
            <div className={s.field}><label htmlFor="pul">ชีพจร</label><input id="pul" className={`${s.input} ${s.big}`} inputMode="numeric" placeholder="72" value={c} onChange={(e) => setC(e.target.value.replace(/\D/g, "").slice(0, 3))} /></div>
          </div>
        ) : (
          <div className={s.grid3} style={{ alignItems: "end" }}>
            <div className={s.field}><label htmlFor="glu">น้ำตาล mg/dL</label><input id="glu" className={`${s.input} ${s.big}`} inputMode="numeric" placeholder="100" value={a} onChange={(e) => setA(e.target.value.replace(/\D/g, "").slice(0, 3))} /></div>
            <div style={{ gridColumn: "span 2" }}><Seg tall items={[{ v: "before", t: "ก่อนอาหาร" }, { v: "after", t: "หลังอาหาร" }]} value={meal} onChange={setMeal} /></div>
          </div>
        )}
        {when}
        <Btn disabled={busy || !a || (bp && !b)} onClick={save}>{bp ? "บันทึกความดัน" : "บันทึกน้ำตาล"}</Btn>
        {fe ? <div className={s.err}>{fe}</div> : null}
      </Card>
      {!d ? <Loading err={err} /> : (
        <>
          <VitalChart d={d} busy={loading} onRange={pickRange} />
          {d.recent.length ? (
            <Card flat>
              <div className={s.rows}>
                {d.recent.slice(0, 10).map((v) => (
                  <div key={v.id} className={s.hrow}>
                    <span><b>{bp ? `${v.sys}/${v.dia}` : v.glucose}</b> <span className={`${s.sm} ${s.muted}`}>{bp ? (v.pulse ? `ชีพจร ${v.pulse}` : "") : v.meal === "after" ? "หลังอาหาร" : "ก่อนอาหาร"}{v.source === "clinic" ? " วัดที่คลินิก" : ""}</span><span className={`${s.xs} ${s.muted}`} style={{ display: "block" }}>{whenText(v.at, today)}</span></span>
                    <Level level={v.level} label={v.label} />
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// ประวัติ
// ---------------------------------------------------------------------------
const H_TONE: Record<HItem["kind"], [string, Tone]> = { visit: ["steth", "clinic"], lab: ["flask", "lab"], ekg: ["heart", "lab"], vaccine: ["syringe", "vac"] };
function ApptBanner({ a, today, onClick }: { a: Appt; today: string; onClick: () => void }) {
  return (
    <div className={s.banner} style={{ margin: "4px 16px 0", padding: "14px 16px", cursor: "pointer" }} role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.key === "Enter") onClick(); }}>
      <Tile n="cal" tone="clinic" size={40} icon={22} bg="var(--c)" />
      <span><span style={{ display: "block", fontSize: 15, color: "var(--lk)", fontWeight: 600 }}>นัดครั้งต่อไป</span><b style={{ display: "block", fontWeight: 600 }}>{a.purpose ? `${a.purpose} ` : ""}{WD[weekdayOf(a.date)]} {thShortDate(a.date, today)} {a.time}</b></span>
      <Icon n="chev" color="var(--lk)" />
    </div>
  );
}
function HistoryScreen({ ctx, initialKind = "all" }: { ctx: Ctx; initialKind?: "all" | "visit" | "lab" }) {
  const today = ctx.home.today!;
  const [kind, setKind] = useState<"all" | "visit" | "lab">(initialKind);
  const [d, setD, err] = useLoad(() => ctx.api<HistData>("history", { subject: ctx.subject, kind }), [ctx.subject, kind]);
  const [more, setMore] = useState(false);
  const loadMore = async () => {
    if (!d?.nextBefore) return;
    setMore(true);
    try { const n = await ctx.api<HistData>("history", { subject: ctx.subject, kind, before: d.nextBefore }); setD({ ...d, items: [...d.items, ...n.items], nextBefore: n.nextBefore }); } catch (e) { ctx.fail(e); }
    setMore(false);
  };
  const months = useMemo(() => {
    const m = new Map<string, HItem[]>();
    for (const i of d?.items ?? []) (m.get(i.date.slice(0, 7)) ?? m.set(i.date.slice(0, 7), []).get(i.date.slice(0, 7))!).push(i);
    return [...m];
  }, [d]);
  const chips: [string, string][] = [["all", "ทั้งหมด"], ["visit", "มาคลินิก"], ["lab", "ผลแล็บ"], ["vaccine", "วัคซีน"]];
  return (
    <>
      <Top title="ประวัติ" />
      {d?.appointment ? <ApptBanner a={d.appointment} today={today} onClick={() => ctx.push({ n: "appts" })} /> : null}
      <div className={s.chips}>
        {chips.map(([k, t]) => <button key={k} type="button" className={`${s.fchip} ${kind === k ? s.fchipOn : ""}`} onClick={() => (k === "vaccine" ? ctx.push({ n: "vaccines" }) : setKind(k as "all" | "visit" | "lab"))}>{t}</button>)}
      </div>
      {!d ? <Loading err={err} /> : !d.items.length ? <div className={s.empty}>{ctx.home.active?.hn ? "ยังไม่มีประวัติ" : "ยังไม่มีประวัติ เชื่อมกับประวัติคลินิกเพื่อดูการตรวจและผลแล็บ"}</div> : (
        <>
          {months.map(([m, items]) => (
            <div key={m}>
              <div className={s.label}>{thMonthYear(`${m}-01`)}</div>
              <Card flat mt8>
                <div className={s.rows}>
                  {items.map((i) => (
                    <button key={i.kind + i.id} type="button" className={`${s.rowlink} ${s.hitem}`} onClick={() => ctx.push(i.kind === "visit" ? { n: "visit", vn: i.id } : i.kind === "lab" ? { n: "lab", id: i.id } : i.kind === "ekg" ? { n: "ekg", id: i.id } : { n: "vaccines" })}>
                      <Tile n={H_TONE[i.kind][0]} tone={H_TONE[i.kind][1]} size={40} icon={20} />
                      <span className={s.grow}><b>{i.title}</b><small>{i.sub}</small></span>
                      <span className={s.hdate}>{thShortDate(i.date, today)}</span>
                    </button>
                  ))}
                </div>
              </Card>
            </div>
          ))}
          {d.nextBefore ? <div className={s.more}><Btn sec disabled={more} onClick={loadMore}>ดูเพิ่ม</Btn></div> : null}
        </>
      )}
    </>
  );
}

function VisitScreen({ ctx, vn }: { ctx: Ctx; vn: string }) {
  const today = ctx.home.today!;
  const [d, , err] = useLoad(() => ctx.api<VisitData>("visit", { subject: ctx.subject, vn }), [ctx.subject, vn]);
  return (
    <>
      <Top title={d ? `ตรวจรักษา ${thShortDate(d.date)}` : "ตรวจรักษา"} onBack={ctx.back} />
      {!d ? <Loading err={err} /> : (
        <>
          <Card flat first style={{ padding: "2px 16px" }}>
            <div className={s.rows}>
              {d.time ? <div className={s.kv}><span>เวลา</span><b>{d.time}</b></div> : null}
              {d.doctor ? <div className={s.kv}><span>แพทย์</span><b>{d.doctor}</b></div> : null}
              {d.diagnosis ? <div className={s.kv}><span>การวินิจฉัย</span><b>{d.diagnosis}</b></div> : null}
              {d.bp ? <div className={s.kv}><span>ความดัน</span><b>{d.bp} วัดที่คลินิก</b></div> : null}
              {d.weight != null ? <div className={s.kv}><span>น้ำหนัก</span><b>{d.weight} กก.{d.bmi != null ? ` · BMI ${d.bmi}` : ""}</b></div> : null}
              {d.temp != null ? <div className={s.kv}><span>อุณหภูมิ</span><b>{d.temp} °C</b></div> : null}
              {!d.time && !d.doctor && !d.diagnosis && !d.bp && d.weight == null ? <div className={s.kv}><span>วันที่</span><b>{thLongDate(d.date)}</b></div> : null}
            </div>
          </Card>
          {d.drugs.length ? (
            <Card style={{ paddingBottom: 4 }}>
              <CHead n="pill" tone="med" title="ยาที่ได้รับ" right={<button type="button" className={s.link} onClick={() => ctx.push({ n: "meds" })}>ไปที่ยาของฉัน</button>} />
              <div className={s.rows} style={{ marginTop: 4 }}>{d.drugs.map((x) => <div key={x.id} className={s.drug}><b>{x.name}</b><span className={`${s.sm} ${s.muted}`} data-usage="">{x.usage}</span></div>)}</div>
            </Card>
          ) : null}
          {d.labs.length || d.ekgs?.length || d.appointment ? (
            <Card flat>
              <div className={s.rows}>
                {d.labs.map((l) => (
                  <button key={l.id} type="button" className={s.rowlink} onClick={() => ctx.push({ n: "lab", id: l.id })}>
                    <Tile n="flask" tone="lab" /><span className={s.grow}><b>ผลตรวจเลือด</b><small>ส่งตรวจ {thShortDate(l.date, today)}</small></span><Icon n="chev" color="var(--q)" />
                  </button>
                ))}
                {d.ekgs?.map((e) => (
                  <button key={e.id} type="button" className={s.rowlink} onClick={() => ctx.push({ n: "ekg", id: e.id })}>
                    <Tile n="heart" tone="lab" /><span className={s.grow}><b>ผล EKG</b><small>{thShortDate(e.date, today)}</small></span><Icon n="chev" color="var(--q)" />
                  </button>
                ))}
                {d.appointment ? (
                  <div className={s.rowlink} style={{ cursor: "default" }}>
                    <Tile n="cal" tone="clinic" /><span className={s.grow}><b>นัดครั้งต่อไป</b><small>{d.appointment.purpose ? `${d.appointment.purpose} ` : ""}{WD[weekdayOf(d.appointment.date)]} {thShortDate(d.appointment.date, today)} {d.appointment.time}</small></span>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}
        </>
      )}
    </>
  );
}

function EkgScreen({ ctx, id }: { ctx: Ctx; id: string }) {
  const [d, , err] = useLoad(() => ctx.api<EkgData>("ekg", { subject: ctx.subject, id }), [ctx.subject, id]);
  const [opening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    try {
      if (ctx.demo) ctx.flash("ตัวอย่าง: เปิดไฟล์");
      else {
        const { url } = await ctx.api<{ url: string }>("ekgFile", { subject: ctx.subject, id });
        if (ctx.liff?.isInClient()) ctx.liff.openWindow({ url, external: true }); else window.open(url, "_blank");
      }
    } catch (e) { ctx.fail(e); }
    setOpening(false);
  };
  const bad = d?.reading === "see_doctor";
  return (
    <>
      <Top title="ผล EKG" onBack={ctx.back} />
      {!d ? <Loading err={err} /> : (
        <>
          <Card first>
            <CHead n="heart" tone="lab" title={thLongDate(d.date)} />
            <div className={`${s.sm} ${s.muted}`} style={{ margin: "4px 0 0 42px" }}>ตรวจคลื่นไฟฟ้าหัวใจ</div>
          </Card>
          <Card>
            <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
              <Tile n={bad ? "steth" : "check"} tone={bad ? "clinic" : "med"} size={48} icon={26} bg={bad ? "var(--hiT)" : undefined} />
              <div style={{ flex: 1 }}>
                <div className={`${s.sm} ${s.muted}`}>แพทย์อ่านผล</div>
                <b style={{ display: "block", fontSize: 20, fontWeight: 700, lineHeight: 1.35 }}>{bad ? "ควรพบแพทย์" : "ปกติ"}</b>
                {d.note ? <div data-usage="" style={{ marginTop: 6, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{d.note}</div> : null}
              </div>
            </div>
            <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              {bad ? <Btn onClick={() => ctx.push({ n: "appts" })}>นัดพบแพทย์</Btn> : null}
              <Btn sec={bad} disabled={opening} onClick={open}>ดูไฟล์ผล EKG</Btn>
            </div>
          </Card>
        </>
      )}
    </>
  );
}

function LabScreen({ ctx, id }: { ctx: Ctx; id: string }) {
  const today = ctx.home.today!;
  const [d, setD, err] = useLoad(() => ctx.api<LabData>("lab", { subject: ctx.subject, id }), [ctx.subject, id]);
  // ผลที่ยังไม่ได้อ่านค่า: ระบบอ่านให้ตอนเปิดดู · ถามซ้ำทุก 4 วินาที (ไม่เกิน 2 นาที)
  const tries = useRef(0);
  useEffect(() => {
    if (!d?.reading || tries.current >= 30) return;
    const t = setTimeout(() => { tries.current++; ctx.api<LabData>("lab", { subject: ctx.subject, id, poll: true }).then(setD).catch(() => undefined); }, 4000);
    return () => clearTimeout(t);
  }, [d, ctx, id, setD]);
  const [opening, setOpening] = useState(false);
  const pdf = async () => {
    setOpening(true);
    try {
      if (ctx.demo) { ctx.flash("ตัวอย่าง: เปิด PDF"); setOpening(false); return; }
      const idToken = ctx.liff?.getIDToken();
      const r = await fetch("/api/lab-results/view", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, idToken }) });
      const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!r.ok || !j.url) throw new Error(j.error ?? "เปิดไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง");
      if (ctx.liff?.isInClient()) ctx.liff.openWindow({ url: j.url, external: true }); else window.open(j.url, "_blank");
    } catch (e) { ctx.fail(e); }
    setOpening(false);
  };
  // ขอนัดฉีดวัคซีน/นัดพบแพทย์: ส่งคำขอเข้าแชทคลินิก เจ้าหน้าที่ลงนัดให้
  const advise = async (kind: "hbv" | "hav" | "doctor") => {
    try { await ctx.api("labAdvice", { subject: ctx.subject, id, kind }); ctx.flash("ส่งคำขอแล้ว เจ้าหน้าที่จะติดต่อกลับ"); } catch (e) { ctx.fail(e); }
  };
  const watch = d?.values.filter((v) => v.level !== "ok") ?? [];
  const normal = d?.values.filter((v) => v.level === "ok") ?? [];
  const row = (v: LabData["values"][number]) => (
    <div key={v.name + v.section} className={s.labrow} {...(v.canTrend ? { role: "button", tabIndex: 0, style: { cursor: "pointer" }, onClick: () => ctx.push({ n: "trend", name: v.name, unit: v.unit }), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") ctx.push({ n: "trend", name: v.name, unit: v.unit }); } } : {})}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}><span style={{ flex: 1, fontWeight: 600 }}>{v.name}</span><span className={s.num} style={{ fontSize: 20, fontWeight: 600 }}>{v.text}</span><span className={`${s.xs} ${s.muted}`} style={{ minWidth: 40 }}>{v.unit}</span></div>
      <div className={`${s.xs} ${s.muted}`} style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}><span>{v.ref ? `ค่าอ้างอิง ${v.ref}` : ""}</span><Level level={v.level} /></div>
      {v.prev.length ? <div className={`${s.xs} ${s.muted}`} style={{ marginTop: 4 }}>ครั้งก่อน {v.prev.map((p) => `${p.text} (${thShortDate(p.date, today)})`).join(" · ")}</div> : null}
    </div>
  );
  return (
    <>
      <Top title="ผลตรวจเลือด" onBack={ctx.back} right={!d || d.held || d.reading ? undefined : <button type="button" className={s.pill} disabled={opening} onClick={pdf}>ดู PDF</button>} />
      {!d ? <Loading err={err} /> : d.reading ? (
        <Card first><div style={{ fontWeight: 600 }}>กำลังเตรียมผลตรวจ</div><div className={`${s.sm} ${s.muted}`} style={{ marginTop: 6, lineHeight: 1.6 }}>ระบบกำลังอ่านค่าจากผลแล็บ อีกสักครู่หน้านี้จะแสดงผลให้เอง</div><div className={s.skel} style={{ marginTop: 12 }} /></Card>
      ) : (
        <>
          <Card first>
            <CHead n="flask" tone="lab" title={thLongDate(d.resultDate)} />
            <div className={`${s.sm} ${s.muted}`} style={{ margin: "4px 0 0 42px" }}>{d.lab}{d.orderDate ? ` ส่งตรวจ ${thShortDate(d.orderDate, today)}` : ""}</div>
          </Card>
          {d.held ? (
            <Card>
              <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                <Tile n="steth" tone="clinic" size={48} icon={26} bg="var(--hiT)" />
                <div style={{ flex: 1 }}>
                  <b style={{ display: "block", fontSize: 20, fontWeight: 700, lineHeight: 1.35 }}>ผลตรวจออกแล้ว<br />กรุณามาพบแพทย์</b>
                  <div className={s.sm} style={{ marginTop: 6, lineHeight: 1.6 }}>แพทย์จะอธิบายผลและแนวทางดูแลให้ที่คลินิก ผลของครั้งนี้จะแสดงในสมุดหลังพบแพทย์</div>
                </div>
              </div>
              <div style={{ marginTop: 16 }}><Btn onClick={() => advise("doctor")}>นัดพบแพทย์</Btn></div>
            </Card>
          ) : null}
          {d.advice?.length ? (
            <>
              <div className={s.label}>คำแนะนำจากคลินิก</div>
              <Card flat mt8>
                <div className={s.rows}>
                  {d.advice.map((a, i) => (
                    <div key={i} className={s.labrow}>
                      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                        <Tile n={a.tone === "vaccine" ? "syringe" : a.tone === "doctor" ? "steth" : a.tone === "good" ? "check" : "flask"} tone={a.tone === "vaccine" ? "vac" : a.tone === "doctor" ? "clinic" : "lab"} size={40} icon={22} />
                        <div style={{ flex: 1, lineHeight: 1.55, fontWeight: a.tone === "good" ? 400 : 600 }}>{ctx.lang === "en" ? a.en : a.text}</div>
                      </div>
                      {a.vaccine ? <div style={{ marginTop: 12 }}><Btn sec onClick={() => advise(a.vaccine!)}>ขอนัดฉีดวัคซีน</Btn></div> : null}
                    </div>
                  ))}
                </div>
              </Card>
            </>
          ) : null}
          {d.held ? null : d.values.length ? (
            <>
              {watch.length ? <><div className={s.label}>ต้องดู {watch.length} รายการ</div><Card flat mt8><div className={s.rows}>{watch.map(row)}</div></Card></> : null}
              {normal.length ? <><div className={s.label}>ปกติ {normal.length} รายการ</div><Card flat mt8><div className={s.rows}>{normal.map(row)}</div></Card></> : null}
            </>
          ) : (
            <Card>
              <div className={s.sm} style={{ lineHeight: 1.6, marginBottom: 12 }}>ดูผลฉบับเต็มได้ในไฟล์ PDF มีข้อสงสัยเกี่ยวกับผล ทักแชทถามคลินิกได้เลย</div>
              <Btn disabled={opening} onClick={pdf}>ดูผล PDF</Btn>
            </Card>
          )}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// วัคซีน
// ---------------------------------------------------------------------------
function VaccinesScreen({ ctx }: { ctx: Ctx }) {
  const [d, , err] = useLoad(() => ctx.api<VaxData>("vaccines", { subject: ctx.subject }), [ctx.subject]);
  const today = d?.today ?? ctx.home.today!;
  return (
    <>
      <Top title="วัคซีน" onBack={ctx.back} right={<button type="button" aria-label="เพิ่มวัคซีน" className={`${s.iconBtn} ${s.edge}`} onClick={() => ctx.push({ n: "vaccineAdd" })}><Icon n="plus" size={24} color="var(--lk)" w={2.2} /></button>} />
      {!d ? <Loading err={err} /> : (
        <>
          {d.next ? (
            <div className={s.banner} style={{ margin: "4px 16px 0", padding: "14px 16px", background: "var(--vacT)" }}>
              <Tile n="bell" tone="vac" size={40} icon={20} bg="var(--c)" />
              <span><b style={{ display: "block", fontWeight: 600 }}>{d.next.name} เข็ม {d.next.doseNo}</b><span className={`${s.sm} ${s.muted}`}>{WD[weekdayOf(d.next.due)]} {thShortDate(d.next.due, today)} อีก {Math.round((Date.parse(d.next.due) - Date.parse(today)) / 86400_000)} วัน</span></span>
            </div>
          ) : null}
          {!d.groups.length ? <div className={s.empty}>ยังไม่มีวัคซีนในสมุด<br />วัคซีนที่ฉีดที่คลินิกจะขึ้นเอง</div> : d.groups.map((g) => {
            const last = g.doses[g.doses.length - 1];
            const total = Math.max(last.doseTotal ?? 0, g.doses.length + (last.nextDue ? 1 : 0));
            const slots = Array.from({ length: Math.min(total, 6) }, (_, i) => g.doses[i] ?? null);
            return (
              <Card key={g.name}>
                <div style={{ fontSize: 18, fontWeight: 600 }}>{g.name}</div>
                <div className={s.doses}>
                  {slots.map((v, i) => {
                    const next = !v && i === g.doses.length && last.nextDue;
                    return (
                      <div key={i}>
                        <i style={v ? { background: "var(--vac)" } : next ? { background: "var(--vacT)", border: "1.5px dashed var(--vac)" } : { background: "var(--l)" }} />
                        <b>เข็ม {i + 1}</b>
                        <span className={`${s.xs} ${s.muted}`}>{v ? thShortDate(v.givenOn, today) : next ? thShortDate(last.nextDue!, today) : ""}</span>
                      </div>
                    );
                  })}
                </div>
                <div className={s.vsrc}><span>{last.place ?? ""}</span><span>{last.source === "clinic" ? "คลินิกบันทึก" : "บันทึกเอง"}</span></div>
              </Card>
            );
          })}
        </>
      )}
    </>
  );
}

function VaccineAdd({ ctx }: { ctx: Ctx }) {
  const today = ctx.home.today!;
  const [name, setName] = useState(""); const [doseNo, setDoseNo] = useState("1"); const [total, setTotal] = useState("");
  const [given, setGiven] = useState(today); const [next, setNext] = useState(""); const [place, setPlace] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr(null); setBusy(true);
    try { await ctx.api("addVaccine", { subject: ctx.subject, name, doseNo: Number(doseNo), doseTotal: total ? Number(total) : null, givenOn: given, nextDue: next || null, place }); ctx.flash("บันทึกวัคซีนแล้ว"); ctx.back(); }
    catch (e) { setErr(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ"); setBusy(false); }
  };
  return (
    <>
      <Top title="เพิ่มวัคซีน" onBack={ctx.back} />
      <Card first>
        <div className={s.form}>
          <div className={s.field}><label htmlFor="vn">ชื่อวัคซีน</label><input id="vn" className={s.input} placeholder="เช่น ไข้หวัดใหญ่" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className={s.grid2}>
            <div className={s.field}><label htmlFor="vd">เข็มที่</label><input id="vd" className={s.input} inputMode="numeric" value={doseNo} onChange={(e) => setDoseNo(e.target.value.replace(/\D/g, "").slice(0, 2))} /></div>
            <div className={s.field}><label htmlFor="vt">ทั้งหมดกี่เข็ม</label><input id="vt" className={s.input} inputMode="numeric" placeholder="ไม่ทราบ" value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, "").slice(0, 2))} /></div>
          </div>
          <div className={s.grid2}>
            <DateField id="vg" label="วันที่ฉีด" value={given} max={today} onChange={(v) => setGiven(v || today)} />
            <DateField id="vx" label="นัดเข็มถัดไป" value={next} min={given} onChange={setNext} />
          </div>
          <div className={s.field}><label htmlFor="vp">สถานที่ฉีด</label><input id="vp" className={s.input} placeholder="เช่น โรงพยาบาลใกล้บ้าน" value={place} onChange={(e) => setPlace(e.target.value)} /></div>
          {err ? <div className={s.err}>{err}</div> : null}
        </div>
      </Card>
      <div className={s.bottom}><div><Btn disabled={busy || !name} onClick={save}>บันทึกวัคซีน</Btn></div></div>
    </>
  );
}

// ---------------------------------------------------------------------------
// ฉัน
// ---------------------------------------------------------------------------
function MeScreen({ ctx }: { ctx: Ctx }) {
  const h = ctx.home;
  const switchTo = async (sub: string) => { try { await ctx.api("prefs", { activeSubject: sub }); await ctx.loadHome(sub); } catch (e) { ctx.fail(e); } };
  return (
    <>
      <Top title="ฉัน" />
      <div className={`${s.label} ${s.labelTight}`}>คนในครอบครัว</div>
      <Card flat mt8>
        <div className={s.rows}>
          {h.people.map((p) => <PersonRow key={p.subject} p={p} current={p.subject === ctx.subject} onClick={() => switchTo(p.subject)} />)}
          <AddFamilyRow onClick={() => ctx.push({ n: "familyAdd" })} />
        </div>
      </Card>
      {ctx.home.points ? <Card flat>
        <button type="button" className={s.rowlink} style={{ minHeight: 56 }} onClick={() => ctx.push({ n: "points" })}><span className={s.grow}><b>แต้มสุขภาพ</b><small>{ctx.home.points.balance.toLocaleString("en-US")} แต้ม · แลกส่วนลดที่คลินิก</small></span><Icon n="chev" color="var(--q)" /></button>
      </Card> : null}
      <div className={`${s.label} ${s.labelTight}`}>การตั้งค่า</div>
      <Card flat mt8>
        <div className={s.rows}>
          <div className={s.setrow}><span><b>เตือนกินยาทาง LINE</b><span className={`${s.sm} ${s.muted}`}>{h.remindOn === false ? "คลินิกยังไม่เปิดส่ง" : "ตามเวลาของยาแต่ละตัว"}</span></span><Switch on={h.prefs.reminders} label="เตือนกินยาทาง LINE" onChange={(v) => ctx.savePrefs({ reminders: v })} /></div>
          <div className={s.setrow}><span><b>ขนาดตัวอักษร</b></span><div style={{ width: 170 }}><Seg items={[{ v: "normal", t: "ปกติ" }, { v: "large", t: "ใหญ่" }]} value={h.prefs.textSize} onChange={(v) => ctx.savePrefs({ textSize: v })} /></div></div>
          <div className={s.setrow}><span><b>ภาษา</b></span><div style={{ width: 170 }}><Seg items={[{ v: "th", t: "ไทย" }, { v: "en", t: "English" }]} value={ctx.lang} onChange={(v) => ctx.setLang(v as HealthLang)} /></div></div>
          <div style={{ padding: "10px 0 12px" }}><b style={{ display: "block", fontWeight: 600, marginBottom: 8 }}>รูปแบบหน้าแรก</b><LookPicker value={h.prefs.layout ?? "classic"} onChange={(v) => ctx.savePrefs({ layout: v })} /></div>
          <button type="button" className={s.rowlink} style={{ minHeight: 56 }} onClick={() => ctx.push({ n: "homeEdit" })}><span className={s.grow}><b>ปรับแต่งหน้าแรก</b><small>เลือกและเรียงการ์ดในหน้าวันนี้</small></span><Icon n="chev" color="var(--q)" /></button>
          <div style={{ padding: "10px 0 12px" }}><b style={{ display: "block", fontWeight: 600, marginBottom: 8 }}>โหมดหน้าจอ</b><Seg items={[{ v: "system", t: "ตามเครื่อง" }, { v: "light", t: "สว่าง" }, { v: "dark", t: "มืด" }]} value={h.prefs.theme} onChange={(v) => ctx.savePrefs({ theme: v })} /></div>
        </div>
      </Card>
      <Card flat>
        <div className={s.rows}>
          <button type="button" className={s.rowlink} style={{ minHeight: 54 }} onClick={() => ctx.setSheet("profile")}><span className={s.grow}><b>ข้อมูลส่วนตัว</b><small>ชื่อ HN</small></span><Icon n="chev" color="var(--q)" /></button>
          <a className={s.rowlink} style={{ minHeight: 54 }} href="/legal/privacy.html" target="_blank" rel="noreferrer"><span className={s.grow}><b>การยินยอมข้อมูล</b><small>นโยบายความเป็นส่วนตัว</small></span><Icon n="chev" color="var(--q)" /></a>
        </div>
      </Card>
    </>
  );
}

function FamilyAdd({ ctx }: { ctx: Ctx }) {
  const [name, setName] = useState(""); const [rel, setRel] = useState<"child" | "parent" | "spouse" | "other">("child"); const [birth, setBirth] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr(null); setBusy(true);
    try { const { subject } = await ctx.api<{ subject: string }>("addPerson", { name, relation: rel, birthDate: birth || null }); await ctx.api("prefs", { activeSubject: subject }); await ctx.loadHome(subject); ctx.flash("เพิ่มแล้ว"); ctx.back(); }
    catch (e) { setErr(e instanceof Error ? e.message : "เพิ่มไม่สำเร็จ"); setBusy(false); }
  };
  return (
    <>
      <Top title="เพิ่มคนในครอบครัว" onBack={ctx.back} />
      <Card first>
        <CHead n="steth" tone="clinic" title="เคยมาคลินิกแล้ว" />
        <div style={{ fontSize: 16, lineHeight: 1.6, marginTop: 8 }}>ให้เจ้าหน้าที่ผูกให้ที่เคาน์เตอร์คลินิก<br />ลูก: นำสูติบัตรมาแสดง<br />ผู้ใหญ่: เจ้าตัวต้องยินยอม<br />ผูกแล้ว ข้อมูลจากคลินิกจะขึ้นในสมุดทันที</div>
      </Card>
      <Card>
        <CHead n="user" tone="med" title="ยังไม่เคยมาคลินิก" />
        <div className={s.form} style={{ marginTop: 12 }}>
          <div className={s.field}><label htmlFor="fn">ชื่อ-นามสกุล</label><input id="fn" className={s.input} placeholder="เช่น ด.ญ.ใบเตย รักดี" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><span className={s.flabel}>ความสัมพันธ์</span><Seg items={[{ v: "child", t: "ลูก" }, { v: "parent", t: "พ่อแม่" }, { v: "spouse", t: "คู่สมรส" }, { v: "other", t: "อื่นๆ" }]} value={rel} onChange={setRel} /></div>
          <DateField id="fd" label="วันเกิด" value={birth} onChange={setBirth} placeholder="วว/ดด/ปปปป" />
          {err ? <div className={s.err}>{err}</div> : null}
        </div>
      </Card>
      <div className={s.bottom}><div><Btn disabled={busy || !name.trim()} onClick={save}>เพิ่ม</Btn></div></div>
    </>
  );
}

// ---------------------------------------------------------------------------
// นัดหมาย (ปุ่มเดียวกับในแชท: ยืนยัน / ขอเลื่อน เลือกวัน+ช่วงเวลา / ให้เจ้าหน้าที่โทร)
// ---------------------------------------------------------------------------
// รายละเอียดนัด: เขียนเต็ม "วันพุธที่ 23 ธันวาคม 2569"
const fullDay = (d: string) => thaiFullDate(d);
const APPT_STATUS: Record<ApptView["status"], [string, string, string]> = {
  scheduled: ["รอยืนยัน", "var(--m)", "var(--s)"], confirmed: ["ยืนยันแล้ว", "var(--ok)", "var(--band)"], reschedule_requested: ["ขอเลื่อน", "var(--lk)", "var(--al)"],
};
function StatusChip({ st, label }: { st: ApptView["status"]; label?: string }) {
  const [t0, col, bg] = APPT_STATUS[st];
  const t = label ?? t0;
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 28, padding: "0 10px", borderRadius: 14, background: bg, color: col, fontSize: 14, fontWeight: 600, whiteSpace: "nowrap" }}><span style={{ width: 7, height: 7, borderRadius: 4, background: col }} />{t}</span>;
}

function ApptsScreen({ ctx, bookFor }: { ctx: Ctx; bookFor?: string }) {
  const [d, setD, err] = useLoad(() => ctx.api<ApptData>("appts"), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<ApptView | null>(null);
  const [book, setBook] = useState(!!bookFor);
  const cancelReq = async (r: BookReq) => {
    setBusy(r.id);
    try { setD(await ctx.api<ApptData>("bookCancel", { id: r.id })); ctx.flash("ยกเลิกคำขอนัดแล้ว"); } catch (e) { ctx.fail(e); }
    setBusy(null);
  };
  const confirm = async (a: ApptView) => {
    setBusy(a.id);
    try { setD(await ctx.api<ApptData>("apptConfirm", { id: a.id })); ctx.flash("ยืนยันนัดแล้ว"); } catch (e) { ctx.fail(e); }
    setBusy(null);
  };
  const today = d?.today ?? ctx.home.today!;
  return (
    <>
      <Top title="นัดหมาย" onBack={ctx.back} />
      {!d ? <Loading err={err} /> : (
        <>
          {d.appointments.map((a, i) => (
            <Card key={a.id} first={i === 0}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                <Tile n="cal" tone="clinic" size={40} icon={22} />
                <div style={{ flex: 1, minWidth: 0 }}><div className={`${s.sm} ${s.muted}`}>{a.who}</div><div style={{ fontSize: 18, fontWeight: 600 }}>{a.purpose}</div></div>
                <StatusChip st={a.status} />
              </div>
              <div style={{ marginTop: 12, padding: "12px 14px", borderRadius: 12, background: "var(--s)" }}>
                <div style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.25 }}>{fullDay(a.date)}</div>
                <div className={`${s.num} ${s.muted}`} style={{ fontSize: 16 }}>{a.time}</div>
              </div>
              {a.instructions ? <div className={`${s.sm} ${s.muted}`} style={{ display: "flex", gap: 8, marginTop: 10 }}><Icon n="bell" size={18} color="var(--m)" w={1.8} /><span>{a.instructions}</span></div> : null}
              {a.status === "scheduled" ? (
                <div className={s.grid2} style={{ marginTop: 12, gap: 10 }}>
                  <Btn disabled={busy === a.id} onClick={() => confirm(a)}>ยืนยันนัด</Btn>
                  <Btn sec onClick={() => setRes(a)}>ขอเลื่อน</Btn>
                </div>
              ) : a.status === "confirmed" ? (
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}><button type="button" className={s.link} onClick={() => setRes(a)}>ขอเลื่อน</button></div>
              ) : a.request ? (
                <div className={`${s.sm} ${s.muted}`} style={{ marginTop: 10 }}>ขอเป็น <b style={{ color: "var(--n)", fontWeight: 600 }}>{WD[weekdayOf(a.request.date)]} {thShortDate(a.request.date, today)} {a.request.time}</b> รอคลินิกยืนยัน</div>
              ) : (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}><span className={`${s.sm} ${s.muted}`}>เจ้าหน้าที่จะติดต่อกลับ</span><button type="button" className={s.link} onClick={() => setRes(a)}>เลือกวันใหม่</button></div>
              )}
            </Card>
          ))}
          {(d.requests ?? []).map((r, i) => (
            <Card key={r.id} first={i === 0 && !d.appointments.length}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                <Tile n="cal" tone="clinic" size={40} icon={22} />
                <div style={{ flex: 1, minWidth: 0 }}><div className={`${s.sm} ${s.muted}`}>{r.who}</div><div style={{ fontSize: 18, fontWeight: 600 }}>{r.purpose}</div></div>
                <StatusChip st="reschedule_requested" label="รอคลินิกยืนยัน" />
              </div>
              <div style={{ marginTop: 12, padding: "12px 14px", borderRadius: 12, background: "var(--s)" }}>
                <div style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.25 }}>{fullDay(r.date)}</div>
                <div className={`${s.num} ${s.muted}`} style={{ fontSize: 16 }}>{r.time}</div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 16, marginTop: 10 }}>
                <button type="button" className={s.link} disabled={busy === r.id} onClick={() => setBook(true)}>แก้คำขอ</button>
                <button type="button" className={s.link} disabled={busy === r.id} onClick={() => cancelReq(r)}>ยกเลิกคำขอ</button>
              </div>
            </Card>
          ))}
          {!d.appointments.length && !(d.requests ?? []).length ? <div className={s.empty}>ยังไม่มีนัด</div> : null}
          <Card>
            <CHead n="plus" tone="clinic" title="ต้องการนัดใหม่" />
            <div className={`${s.sm} ${s.muted}`} style={{ margin: "6px 0 12px" }}>เลือกเรื่อง วัน และเวลาที่สะดวก คลินิกจะยืนยันนัดทาง LINE</div>
            <Btn onClick={() => setBook(true)}>นัดใหม่</Btn>
            <div style={{ textAlign: "center", marginTop: 10 }}><button type="button" className={s.link} onClick={() => (ctx.liff?.isInClient() ? ctx.liff.closeWindow() : ctx.flash("เปิดแชทของคลินิกใน LINE แล้วพิมพ์คำถาม"))}>มีคำถาม ทักแชท</button></div>
          </Card>
          <div style={{ height: 12 }} />
        </>
      )}
      {res ? <RescheduleSheet ctx={ctx} appt={res} today={today} onClose={() => setRes(null)} onDone={(nd) => { setD(nd); setRes(null); }} /> : null}
      {book ? <BookSheet ctx={ctx} today={today} about={bookFor} onClose={() => setBook(false)} onDone={(nd) => { setD(nd); setBook(false); }} /> : null}
    </>
  );
}

/** นัดใหม่: นัดให้ใคร · เรื่อง · วัน · เวลา → คำขอให้คลินิกยืนยัน (ส่งซ้ำ = แก้คำขอเดิมของคนนั้น) */
function BookSheet({ ctx, today, about, onClose, onDone }: { ctx: Ctx; today: string; about?: string; onClose: () => void; onDone: (d: ApptData) => void }) {
  const [opt, , err] = useLoad(() => ctx.api<BookOptions>("bookOptions"), []);
  const [who, setWho] = useState<string | null>(ctx.subject ?? null);
  const [purpose, setPurpose] = useState<string | null>(about ? "other" : null);
  const [other, setOther] = useState(about ?? "");
  // มาจาก "นัดรับยา": คลินิกมีเรื่องนัดรับยาอยู่แล้ว เลือกอันนั้นให้ · ไม่มีจึงใช้ อื่นๆ
  useEffect(() => {
    const hit = about ? opt?.purposes.find((x) => /รับยา/.test(x.name)) : null;
    if (hit) { setPurpose(hit.id); setOther(""); }
  }, [opt, about]);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const person = opt?.people.find((p) => p.subject === who) ?? (opt?.people.length === 1 ? opt.people[0] : null);
  const daySlots = opt?.days.find((x) => x.date === day)?.slots ?? [];
  const ready = !!person && !!purpose && (purpose !== "other" || !!other.trim()) && !!day && !!slot;
  const send = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      const nd = await ctx.api<ApptData>("bookRequest", { subject: person!.subject, purposeId: purpose, other: other.trim(), date: day, slotId: slot });
      ctx.flash("ส่งคำขอนัดแล้ว รอคลินิกยืนยัน");
      onDone(nd);
    } catch (e) { ctx.fail(e); setBusy(false); }
  };
  const choice = (on: boolean): React.CSSProperties => ({ minHeight: 48, borderRadius: 12, border: on ? "2px solid var(--lk)" : "1px solid var(--ib)", background: on ? "var(--al)" : "var(--c)", color: "var(--n)", fontSize: 15, fontWeight: on ? 600 : 500, lineHeight: 1.25, cursor: "pointer", fontFamily: "inherit", padding: "4px 6px" });
  let n = 0;
  return (
    <>
      <div className={s.sheetBg} onClick={onClose} />
      <div className={s.sheet} role="dialog" aria-label="นัดใหม่">
        <div className={s.grab} />
        <h2>นัดใหม่</h2>
        {!opt ? <Loading err={err} /> : (
          <>
            {opt.people.length > 1 ? (
              <>
                <span className={s.flabel}>{++n}. นัดให้ใคร</span>
                <div className={s.grid2} style={{ gap: 8, marginBottom: 16 }}>
                  {opt.people.map((p) => <button key={p.subject} type="button" aria-pressed={person?.subject === p.subject} style={choice(person?.subject === p.subject)} onClick={() => setWho(p.subject)}>{p.name}</button>)}
                </div>
              </>
            ) : null}
            <span className={s.flabel}>{++n}. เรื่องที่นัด</span>
            <div className={s.grid2} style={{ gap: 8 }}>
              {opt.purposes.map((x) => <button key={x.id} type="button" aria-pressed={purpose === x.id} style={choice(purpose === x.id)} onClick={() => setPurpose(x.id)}>{x.name}</button>)}
              <button type="button" aria-pressed={purpose === "other"} style={choice(purpose === "other")} onClick={() => setPurpose("other")}>อื่นๆ</button>
            </div>
            {purpose === "other" ? <input className={s.input} style={{ marginTop: 8 }} maxLength={60} placeholder="เช่น ตรวจสุขภาพก่อนเข้างาน" value={other} onChange={(e) => setOther(e.target.value)} aria-label="เรื่องที่ต้องการนัด" /> : null}
            <span className={s.flabel} style={{ marginTop: 16 }}>{++n}. เลือกวัน</span>
            {opt.days.length ? (
              <div className={s.grid4}>
                {opt.days.map((x) => <button key={x.date} type="button" aria-pressed={day === x.date} style={{ ...choice(day === x.date), minHeight: 56 }} onClick={() => { setDay(x.date); setSlot(x.slots.length === 1 ? x.slots[0].id : null); }}>{WD[weekdayOf(x.date)]}<br />{thShortDate(x.date, today)}</button>)}
              </div>
            ) : <div className={`${s.sm} ${s.muted}`}>ช่วงนี้ไม่มีวันว่างให้เลือก</div>}
            <span className={s.flabel} style={{ marginTop: 16 }}>{++n}. เลือกเวลา</span>
            {day ? (
              <div className={s.grid2} style={{ gap: 8 }}>
                {daySlots.map((x) => <button key={x.id} type="button" aria-pressed={slot === x.id} style={{ ...choice(slot === x.id), minHeight: 56 }} onClick={() => setSlot(x.id)}>{x.label}<br /><span className={s.num}>{x.start}–{x.end}</span></button>)}
              </div>
            ) : <div className={`${s.sm} ${s.muted}`}>เลือกวันก่อน</div>}
            <div style={{ marginTop: 16 }}><Btn disabled={busy || !ready} onClick={send}>ส่งคำขอนัด</Btn></div>
            <div className={`${s.sm} ${s.muted}`} style={{ textAlign: "center", marginTop: 8 }}>คลินิกจะยืนยันนัดทาง LINE</div>
          </>
        )}
      </div>
    </>
  );
}

function RescheduleSheet({ ctx, appt, today, onClose, onDone }: { ctx: Ctx; appt: ApptView; today: string; onClose: () => void; onDone: (d: ApptData) => void }) {
  const [opt, , err] = useLoad(() => ctx.api<ResOptions>("apptOptions", { id: appt.id }), [appt.id]);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const daySlots = opt?.days.find((x) => x.date === day)?.slots ?? [];
  const send = async (call: boolean) => {
    setBusy(true);
    try {
      const nd = await ctx.api<ApptData>("apptReschedule", call ? { id: appt.id, call: true } : { id: appt.id, date: day, slotId: slot });
      ctx.flash(call ? "ส่งเรื่องแล้ว เจ้าหน้าที่จะโทรหา" : "ส่งคำขอเลื่อนแล้ว รอคลินิกยืนยัน");
      onDone(nd);
    } catch (e) { ctx.fail(e); setBusy(false); }
  };
  const choice = (on: boolean): React.CSSProperties => ({ minHeight: 56, borderRadius: 12, border: on ? "2px solid var(--lk)" : "1px solid var(--ib)", background: on ? "var(--al)" : "var(--c)", color: "var(--n)", fontSize: 15, fontWeight: on ? 600 : 500, lineHeight: 1.25, cursor: "pointer", fontFamily: "inherit", padding: "4px 2px" });
  return (
    <>
      <div className={s.sheetBg} onClick={onClose} />
      <div className={s.sheet} role="dialog" aria-label="ขอเลื่อนนัด">
        <div className={s.grab} />
        <h2>ขอเลื่อนนัด</h2>
        <div className={`${s.sm} ${s.muted}`} style={{ marginBottom: 14 }}>{appt.purpose} เดิม {WD[weekdayOf(appt.date)]} {thShortDate(appt.date, today)} {appt.time}</div>
        {!opt ? <Loading err={err} /> : (
          <>
            <span className={s.flabel}>1. เลือกวัน</span>
            {opt.days.length ? (
              <div className={s.grid4}>
                {opt.days.map((x) => <button key={x.date} type="button" aria-pressed={day === x.date} style={choice(day === x.date)} onClick={() => { setDay(x.date); setSlot(x.slots.length === 1 ? x.slots[0].id : null); }}>{WD[weekdayOf(x.date)]}<br />{thShortDate(x.date, today)}</button>)}
              </div>
            ) : <div className={`${s.sm} ${s.muted}`}>ช่วงนี้ไม่มีวันว่างให้เลือก</div>}
            <span className={s.flabel} style={{ marginTop: 16 }}>2. เลือกเวลา</span>
            {day ? (
              <div className={s.grid2} style={{ gap: 8 }}>
                {daySlots.map((x) => <button key={x.id} type="button" aria-pressed={slot === x.id} style={choice(slot === x.id)} onClick={() => setSlot(x.id)}>{x.label}<br /><span className={s.num}>{x.start}–{x.end}</span></button>)}
              </div>
            ) : <div className={`${s.sm} ${s.muted}`}>เลือกวันก่อน</div>}
            <div style={{ marginTop: 16 }}><Btn disabled={busy || !day || !slot} onClick={() => send(false)}>ส่งคำขอเลื่อน</Btn></div>
          </>
        )}
        <div style={{ textAlign: "center", marginTop: 12 }}><button type="button" className={s.link} disabled={busy} onClick={() => send(true)}>ไม่สะดวกวันไหนเลย ให้เจ้าหน้าที่โทร</button></div>
      </div>
    </>
  );
}

/** ส่วนสูง: คนไข้กรอกเอง (ว่าง = ล้าง) · ยังไม่กรอก = แสดงค่าประมาณจากน้ำหนัก/BMI ที่คลินิกวัด */
function HeightField({ ctx, subject, body }: { ctx: Ctx; subject: string; body?: { heightCm: number | null; estimate: number | null } }) {
  const [saved, setSaved] = useState(body ?? { heightCm: null, estimate: null });
  const [v, setV] = useState(body?.heightCm != null ? String(body.heightCm) : "");
  const [busy, setBusy] = useState(false);
  const dirty = v.trim() !== (saved.heightCm != null ? String(saved.heightCm) : "");
  const save = async () => {
    setBusy(true);
    try {
      const r = ctx.demo ? { heightCm: v.trim() ? Number(v) : null, estimate: null } : await ctx.api<{ heightCm: number | null; estimate: number | null }>("setHeight", { subject, height: v.trim() });
      setSaved(r); setV(r.heightCm != null ? String(r.heightCm) : ""); ctx.flash("บันทึกส่วนสูงแล้ว");
    } catch (e) { ctx.fail(e); }
    setBusy(false);
  };
  return (
    <div style={{ marginTop: 14 }}>
      <label className={s.flabel} htmlFor="hb-h">ส่วนสูง (ซม.)</label>
      <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
        <input id="hb-h" className={s.input} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder={saved.estimate ? `ประมาณ ${saved.estimate}` : "เช่น 165"} />
        {dirty ? <button type="button" className={s.pill} disabled={busy} onClick={save}>บันทึก</button> : null}
      </div>
      {saved.heightCm == null && saved.estimate ? <div className={`${s.xs} ${s.muted}`} style={{ marginTop: 6 }}>ประมาณจากน้ำหนักและ BMI ที่คลินิกวัดล่าสุด กรอกค่าจริงเพื่อให้ตรงขึ้น</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// แนวโน้มค่าเลือด (กราฟ)
// ---------------------------------------------------------------------------
/** เส้นเล็กในแถว/การ์ด: จุดสุดท้ายเป็นสีสถานะ */
function Spark({ values, color }: { values: number[]; color: string }) {
  const w = 84, h = 34, pad = 4, lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => [pad + (i * (w - 2 * pad)) / Math.max(1, values.length - 1), h - pad - ((v - lo) / span) * (h - 2 * pad)] as const);
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ flexShrink: 0 }}>
      <polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} fill="none" stroke="var(--m)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r={4} fill={color} />
    </svg>
  );
}

function refBand(ref: string): { lo: number | null; hi: number | null } {
  const t = ref.replace(/,/g, "").trim();
  let m = t.match(/^(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: Number(m[1]), hi: Number(m[2]) };
  m = t.match(/^(?:<|≤|<=)\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: null, hi: Number(m[1]) };
  m = t.match(/^(?:>|≥|>=)\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: Number(m[1]), hi: null };
  return { lo: null, hi: null };
}

function TrendChart({ points, refText, today }: { points: TrendData["points"]; refText: string; today: string }) {
  const W = 342, H = 210, x0 = 40, x1 = W - 14, y0 = 18, y1 = H - 30;
  const band = refBand(refText);
  const vals = points.map((p) => p.value);
  let lo = Math.min(...vals, ...(band.lo != null ? [band.lo] : [])), hi = Math.max(...vals, ...(band.hi != null ? [band.hi] : []));
  const padv = (hi - lo || Math.abs(hi) * 0.1 || 1) * 0.15;
  lo -= padv; hi += padv * 1.4;
  // ระยะห่างตามวันที่ตรวจจริง แต่ไม่ชิดจนตัวเลขทับกัน
  const xs = spreadX(points.map((p) => Date.parse(p.date)), x0 + 14, x1 - 14, 36);
  const X = (i: number) => xs[i];
  const Y = (v: number) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);
  const fmt = (v: number) => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
  const bTop = band.hi != null ? Math.max(y0, Y(band.hi)) : y0, bBot = band.lo != null ? Math.min(y1, Y(band.lo)) : y1;
  const hasBand = band.lo != null || band.hi != null;
  const ticks = [0, 1, 2].map((k) => lo + ((hi - lo) * (k + 0.5)) / 3);
  const last = points.length - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`กราฟ ${points.length} ครั้งล่าสุด ค่าล่าสุด ${points[last].text}`} style={{ display: "block", maxWidth: 480, margin: "0 auto" }}>
      {hasBand ? <rect x={x0} y={bTop} width={x1 - x0} height={Math.max(0, bBot - bTop)} fill="var(--labBand)" opacity={0.55} /> : null}
      {ticks.map((v) => <g key={v}><line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} stroke="var(--l)" /><text x={x0 - 6} y={Y(v) + 4} textAnchor="end" fontSize={11} fill="var(--q)">{fmt(v)}</text></g>)}
      <polyline points={points.map((p, i) => `${X(i).toFixed(1)},${Y(p.value).toFixed(1)}`).join(" ")} fill="none" stroke="var(--m)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      {points.map((p, i) => {
        const col = LEVEL_COLOR[p.level];
        const end = i === last;
        return (
          <g key={p.date + i}>
            <circle cx={X(i)} cy={Y(p.value)} r={end ? 6 : 4} fill={end ? col : "var(--c)"} stroke={col} strokeWidth={2} />
            <text x={X(i)} y={Y(p.value) - 11} textAnchor="middle" fontSize={12} fontWeight={600} fill={end ? "var(--n)" : "var(--m)"}>{p.text}</text>
            <text x={end && points.length > 1 ? x1 + 8 : X(i)} y={H - 10} textAnchor={end && points.length > 1 ? "end" : "middle"} fontSize={11} fill="var(--q)">{thShortDate(p.date, today)}</text>
          </g>
        );
      })}
    </svg>
  );
}

function PointsLoad({ ctx }: { ctx: Ctx }) {
  const [d, setD, err] = useLoad(() => ctx.api<PointsData>("points", { subject: ctx.subject }), [ctx.subject]);
  const reload = async () => { setD(await ctx.api<PointsData>("points", { subject: ctx.subject })); void ctx.loadHome(); };
  if (!d) return <><Top title="แต้มสุขภาพ" onBack={ctx.back} /><Loading err={err} /></>;
  return (
    <PointsScreen d={d} today={ctx.home.today ?? ""} onBack={ctx.back}
      onRedeem={async (r) => { try { const c = await ctx.api<PointsCode>("redeem", { subject: ctx.subject, rewardId: r.id }); await reload(); return c; } catch (e) { ctx.fail(e); return null; } }}
      onCancel={async (code) => { try { await ctx.api("redeemCancel", { subject: ctx.subject, code }); await reload(); ctx.flash("ยกเลิกแล้ว คืนแต้มให้แล้ว"); } catch (e) { ctx.fail(e); } }} />
  );
}

function TrendScreen({ ctx, name, unit }: { ctx: Ctx; name: string; unit: string }) {
  const today = ctx.home.today!;
  const [d, , err] = useLoad(() => ctx.api<TrendData>("trend", { subject: ctx.subject, name, unit }), [ctx.subject, name, unit]);
  const [range, setRange] = useState<"6m" | "1y" | "all" | null>(null);
  const days = (a: string) => Math.round((Date.parse(today) - Date.parse(a)) / 86400_000);
  const pts = d?.points ?? [];
  const within = (n: number) => pts.filter((p) => days(p.date) <= n);
  // เริ่มที่ 1 ปีถ้าในช่วงนั้นมีอย่างน้อย 2 ครั้ง ไม่งั้นแสดงทั้งหมด
  const eff = range ?? (within(365).length >= 2 ? "1y" : "all");
  const shown = eff === "6m" ? within(183) : eff === "1y" ? within(365) : pts;
  const latest = pts[pts.length - 1];
  const first = shown[0];
  return (
    <>
      <Top title="แนวโน้ม" onBack={ctx.back} />
      {!d ? <Loading err={err} /> : !latest ? <Card first><div className={s.sm}>ยังไม่มีผลที่ใช้ดูแนวโน้มได้</div></Card> : (
        <>
          <Card first>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
              <div style={{ flex: 1 }}>
                <div className={`${s.sm} ${s.muted}`}>{d.name}</div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}><span className={s.num} style={{ fontSize: 36, fontWeight: 600, color: latest.level === "ok" ? "var(--n)" : LEVEL_COLOR[latest.level] }}>{latest.text}</span><span className={s.muted}>{d.unit}</span></div>
                <div className={`${s.sm} ${s.muted}`}>{thShortDate(latest.date, today)}{d.ref ? ` · ค่าอ้างอิง ${d.ref}` : ""}</div>
              </div>
              <Level level={latest.level} />
            </div>
          </Card>
          <Card flat mt8>
            <div role="tablist" style={{ display: "flex", background: "var(--s)", borderRadius: 12, padding: 3, marginBottom: 10 }}>
              {([["6m", "6 เดือน"], ["1y", "1 ปี"], ["all", "ทั้งหมด"]] as const).map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={eff === k} onClick={() => setRange(k)} style={{ flex: 1, border: 0, borderRadius: 10, padding: "8px 0", fontFamily: "inherit", fontSize: 15, fontWeight: 600, cursor: "pointer", background: eff === k ? "var(--segOn)" : "transparent", color: eff === k ? "var(--n)" : "var(--m)", boxShadow: eff === k ? "0 1px 3px var(--sh)" : "none" }}>{t}</button>
              ))}
            </div>
            {shown.length >= 2 ? <TrendChart points={shown} refText={d.ref} today={today} /> : <div className={`${s.sm} ${s.muted}`} style={{ padding: "24px 0", textAlign: "center" }}>ช่วงนี้มีผลครั้งเดียว ลองเลือกช่วงที่กว้างขึ้น</div>}
            {first && shown.length >= 2 ? <div className={`${s.xs} ${s.muted}`} style={{ marginTop: 6 }}>{shown.length} ครั้ง ตั้งแต่ {thShortDate(first.date, today)}</div> : null}
          </Card>
          <div className={s.label}>ผลย้อนหลัง</div>
          <Card flat mt8>
            <div className={s.rows}>
              {[...pts].reverse().map((p, i) => (
                <div key={p.date + i} className={s.labrow} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0" }}>
                  <span className={s.muted} style={{ flex: 1 }}>{thShortDate(p.date, today)}</span>
                  <b className={s.num}>{p.text}</b><span className={`${s.xs} ${s.muted}`}>{d.unit}</span>
                  <Level level={p.level} />
                </div>
              ))}
            </div>
          </Card>
          <div className={`${s.xs} ${s.muted}`} style={{ padding: "12px 4px" }}>ค่าอ้างอิงเป็นของห้องแล็บ ใช้ดูแนวโน้มเท่านั้น ปรึกษาแพทย์เมื่อต้องการแปลผล</div>
        </>
      )}
    </>
  );
}
