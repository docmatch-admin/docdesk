"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BOOKING_TEMPLATE_LABEL, DEFAULT_BOOKING_TEMPLATES, normalizeBookingTemplates, type BookingTemplates } from "@/lib/booking-rules";
import { AUTO_CLOSE_EXEMPT_TAGS, DEFAULT_AUTO_CLOSE_HOURS, normalizeAutoCloseHours } from "@/lib/case-flow";
import { DEFAULT_SCORE_RULES, normalizeScoreRules, type ScoreRules } from "@/lib/scoring";
import { AUTO_NOTICE_SETTING_KEY, DEFAULT_AUTO_NOTICES, normalizeAutoNotices } from "@/lib/auto-notice";
import { DEFAULT_SENSITIVE_KEYWORDS, DEFAULT_SENSITIVE_RETENTION_DAYS, normalizeSensitiveKeywords } from "@/lib/sensitive-rules";
import { bangkokDate, summarizeUsage, USD_TO_THB, type LlmUsageRow } from "@/lib/llm-usage";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AppointmentSettings } from "./appointment-settings";
import { HealthPanel } from "./health-panel";
import { AiModelsPanel } from "./ai-models-panel";
import { LineUsagePanel, type Usage } from "./line-usage-panel";
import { PriceAlerts } from "./price-alerts";
import { SetGroup, SetLine, SettingsContext, SettingsRoleContext, Switch, type SaveUnit, type SettingsCtx, type SettingsTab } from "./settings-save";
import { areaAccess, visibleSections } from "@/lib/settings-access";
import type { StaffRole } from "@/lib/auth-types";
import { AuditLog } from "./audit-log";
import { RetentionRuns } from "./retention-runs";
import { normalizeRetentionDays, RETENTION_DEFAULTS, RETENTION_MAX_DAYS, RETENTION_MIN_DAYS, RETENTION_SETTING_KEYS } from "@/lib/retention-rules";
import { DisplaySettings } from "./display-settings";
import { HealthBookSettings } from "./health-book-settings";
import { RxCaptureSettings } from "./rx-capture-settings";
import { PointsSettings } from "./points-settings";
import { TagSettings } from "./tag-settings";
import { StaffClient } from "../staff/staff-client";
import { AI_MODE_HINT, AI_MODE_LABEL, CHANNEL_LABEL, type AiMode, type ChannelType } from "@/lib/types";

interface Channel { id: string; type: ChannelType; name: string; ai_mode: AiMode | null; enabled: boolean }
interface Hours { tz: string; days: Record<string, [string, string] | null> }

const DAY = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
/** จันทร์ก่อน อาทิตย์ท้ายสุด */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MODES = Object.keys(AI_MODE_LABEL) as AiMode[];

export const TABS: [SettingsTab, string][] = [
  ["overview", "ภาพรวม"], ["ai", "AI"], ["chat", "แชทและแท็ก"], ["appointments", "นัดหมาย"], ["healthbook", "สมุดสุขภาพ"], ["staff", "เจ้าหน้าที่"], ["team", "ทีมและระบบ"], ["display", "การแสดงผล"],
];

/** ค่าที่การ์ดของหน้านี้แก้ (บันทึกพร้อมกันใน settings) แยกตามการ์ดเพื่อบอกว่าการ์ดไหนยังไม่บันทึก */
const CORE_CARDS: Record<string, { label: string; tab: SettingsTab; keys: string[] }> = {
  mode: { label: "โหมด AI ทั้งระบบ", tab: "ai", keys: ["mode", "minutes"] },
  channels: { label: "รายช่องทาง", tab: "ai", keys: ["channels"] },
  persona: { label: "บุคลิกการตอบ", tab: "ai", keys: ["profile"] },
  hours: { label: "เวลาทำการ", tab: "chat", keys: ["hours"] },
  autoclose: { label: "ย้ายไปเสร็จแล้วอัตโนมัติ", tab: "chat", keys: ["autoCloseHours"] },
  sensitive: { label: "แชทลับ", tab: "chat", keys: ["sensitiveKeywords", "sensitiveDays"] },
  notices: { label: "ข้อความแจ้งลูกค้าอัตโนมัติ", tab: "chat", keys: ["autoNotices"] },
  booking: { label: "ข้อความการจอง", tab: "appointments", keys: ["bookingTemplates"] },
  score: { label: "เกณฑ์คะแนนเจ้าหน้าที่", tab: "team", keys: ["scoreRules"] },
  retention: { label: "การเก็บรูปภาพ", tab: "team", keys: ["retentionDays"] },
  dataRetention: { label: "การเก็บงานและนัดยกเลิก", tab: "team", keys: ["taskKeepDays", "cancelledKeepDays"] },
};

/** preview: ข้อมูลตั้งต้นสำหรับภาพตัวอย่าง/เทสต์ (หน้าใช้งานจริงไม่ส่ง โหลดจากฐานข้อมูลเสมอ) */
export interface SettingsPreview {
  tab?: SettingsTab;
  health?: Parameters<typeof HealthPanel>[0] extends infer P ? P extends { initial?: infer H } ? H : never : never;
  usage?: Usage;
  models?: Parameters<typeof AiModelsPanel>[0] extends infer P ? P extends { initial?: infer M } ? M : never : never;
  appointments?: Parameters<typeof AppointmentSettings>[0] extends infer P ? P extends { initial?: infer A } ? A : never : never;
  channels?: Channel[];
  hours?: Hours;
  tags?: Parameters<typeof TagSettings>[0] extends infer P ? P extends { initialTags?: infer T } ? T : never : never;
  retentionRuns?: Parameters<typeof RetentionRuns>[0] extends infer P ? P extends { initial?: infer R } ? R : never : never;
  audit?: Parameters<typeof AuditLog>[0] extends infer P ? P extends { initial?: infer A } ? A : never : never;
  tagRules?: Parameters<typeof TagSettings>[0] extends infer P ? P extends { initialRules?: infer R } ? R : never : never;
}

export function SettingsClient({ preview, role = "admin", meId }: { preview?: SettingsPreview; role?: StaffRole; meId?: string } = {}) {
  const sb = useMemo(() => supabaseBrowser(), []);
  // หมวดย่อยที่ role นี้เห็น (agent ไม่เห็น AI และทีมและระบบ) · สิทธิ์จริงบังคับที่ฐานข้อมูลและ API
  const sections = visibleSections(role);
  const tabs = TABS.filter(([k]) => sections.includes(k));
  const isTab = (v: unknown): v is SettingsTab => tabs.some(([k]) => k === v);
  const can = (area: Parameters<typeof areaAccess>[1]) => areaAccess(role, area);
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<SettingsTab>(preview?.tab && sections.includes(preview.tab) ? preview.tab : sections[0] ?? "display");
  const [mode, setMode] = useState<AiMode>("assist");
  const [minutes, setMinutes] = useState(5);
  const [hours, setHours] = useState<Hours>(preview?.hours ?? { tz: "Asia/Bangkok", days: {} });
  const [profile, setProfile] = useState({ name: "", tone: "" });
  const [channels, setChannels] = useState<Channel[]>(preview?.channels ?? []);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [usage, setUsage] = useState<LlmUsageRow[]>([]);
  const [scoreRules, setScoreRules] = useState<ScoreRules>(DEFAULT_SCORE_RULES);
  const [retentionDays, setRetentionDays] = useState(90);
  // นโยบายเก็บข้อมูล: งานที่เสร็จแล้ว / นัดที่ยกเลิก (ต่ำสุด 7 วัน)
  const [taskKeepDays, setTaskKeepDays] = useState<number>(RETENTION_DEFAULTS.taskDays);
  const [cancelledKeepDays, setCancelledKeepDays] = useState<number>(RETENTION_DEFAULTS.cancelledAppointmentDays);
  const [autoCloseHours, setAutoCloseHours] = useState(DEFAULT_AUTO_CLOSE_HOURS);
  const [sensitiveKeywords, setSensitiveKeywords] = useState(DEFAULT_SENSITIVE_KEYWORDS.join("\n"));
  const [sensitiveDays, setSensitiveDays] = useState(DEFAULT_SENSITIVE_RETENTION_DAYS);
  const [autoNotices, setAutoNotices] = useState(DEFAULT_AUTO_NOTICES);
  const [bookingTemplates, setBookingTemplates] = useState<BookingTemplates>(DEFAULT_BOOKING_TEMPLATES);
  // ค่าที่บันทึกล่าสุดต่อคีย์ (JSON) เทียบกับค่าปัจจุบัน → การ์ดไหนยังไม่บันทึก
  const [baseline, setBaseline] = useState<Record<string, string> | null>(null);

  // การ์ดอื่นที่มีข้อมูลของตัวเอง (นัดหมาย เวลาเปิดคลินิก โมเดล AI) ลงทะเบียนกับปุ่มบันทึกรวม
  const [units, setUnits] = useState<Record<string, { unit: SaveUnit; dirty: boolean }>>({});
  const [alerts, setAlerts] = useState<Record<string, { tab: SettingsTab; on: boolean }>>({});
  const ctx = useMemo<SettingsCtx>(() => ({
    setUnit: (unit, dirty) => setUnits((cur) => (cur[unit.id]?.dirty === dirty && cur[unit.id]?.unit.label === unit.label ? { ...cur, [unit.id]: { unit, dirty } } : { ...cur, [unit.id]: { unit, dirty } })),
    removeUnit: (id) => setUnits((cur) => { const next = { ...cur }; delete next[id]; return next; }),
    setAlert: (key, t, on) => setAlerts((cur) => (cur[key]?.on === on ? cur : { ...cur, [key]: { tab: t, on } })),
  }), []);

  // หมวดที่เลือกจำใน URL (?section=) · สลับหมวดไม่เตือน ค่าที่แก้คงอยู่จนกดบันทึก
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("section");
    if (isTab(q)) setTab(q);
  }, []);
  const pickTab = useCallback((t: SettingsTab) => {
    setTab(t);
    const url = new URL(window.location.href);
    url.searchParams.set("section", t);
    url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  }, []);

  useEffect(() => {
    // ค่าใช้จ่าย AI เฉพาะ admin (ฐานข้อมูลก็ไม่ให้ agent อ่าน)
    if (isAdmin) sb.from("llm_usage_daily").select("*").gte("day", `${bangkokDate().slice(0, 7)}-01`)
      .then(({ data }) => setUsage((data ?? []) as LlmUsageRow[]));
    Promise.all([
      sb.from("settings").select("key, value"),
      sb.from("channels").select("id, type, name, ai_mode, enabled").order("created_at"),
    ]).then(([{ data }, { data: ch }]) => {
      const v = {
        mode: "assist" as AiMode, minutes: 5, hours: { tz: "Asia/Bangkok", days: {} } as Hours, profile: { name: "", tone: "" },
        retentionDays: 90, taskKeepDays: RETENTION_DEFAULTS.taskDays as number, cancelledKeepDays: RETENTION_DEFAULTS.cancelledAppointmentDays as number, scoreRules: DEFAULT_SCORE_RULES, autoCloseHours: DEFAULT_AUTO_CLOSE_HOURS, bookingTemplates: DEFAULT_BOOKING_TEMPLATES,
        sensitiveKeywords: DEFAULT_SENSITIVE_KEYWORDS.join("\n"), sensitiveDays: DEFAULT_SENSITIVE_RETENTION_DAYS,
        autoNotices: DEFAULT_AUTO_NOTICES,
        channels: (ch ?? []) as Channel[],
      };
      for (const r of data ?? []) {
        if (r.key === "ai_mode") v.mode = r.value as AiMode;
        if (r.key === "fallback_minutes") v.minutes = Number(r.value);
        if (r.key === "business_hours") v.hours = r.value as Hours;
        if (r.key === "clinic_profile") v.profile = r.value as { name: string; tone: string };
        if (r.key === "media_retention_days") v.retentionDays = Number(r.value);
        if (r.key === RETENTION_SETTING_KEYS.taskDays) v.taskKeepDays = normalizeRetentionDays(r.value, RETENTION_DEFAULTS.taskDays);
        if (r.key === RETENTION_SETTING_KEYS.cancelledAppointmentDays) v.cancelledKeepDays = normalizeRetentionDays(r.value, RETENTION_DEFAULTS.cancelledAppointmentDays);
        if (r.key === "score_rules") v.scoreRules = normalizeScoreRules(r.value);
        if (r.key === "auto_close_hours") v.autoCloseHours = normalizeAutoCloseHours(r.value);
        if (r.key === AUTO_NOTICE_SETTING_KEY) v.autoNotices = normalizeAutoNotices(r.value);
        if (r.key === "booking_templates") v.bookingTemplates = normalizeBookingTemplates(r.value);
        if (r.key === "sensitive_keywords") v.sensitiveKeywords = normalizeSensitiveKeywords(r.value).join("\n");
        if (r.key === "sensitive_media_retention_days") v.sensitiveDays = Number(r.value);
      }
      setMode(v.mode); setMinutes(v.minutes); setHours(v.hours); setProfile(v.profile); setRetentionDays(v.retentionDays); setTaskKeepDays(v.taskKeepDays); setCancelledKeepDays(v.cancelledKeepDays);
      setScoreRules(v.scoreRules); setAutoCloseHours(v.autoCloseHours); setBookingTemplates(v.bookingTemplates);
      setAutoNotices(v.autoNotices);
      setSensitiveKeywords(v.sensitiveKeywords); setSensitiveDays(v.sensitiveDays); setChannels(v.channels);
      setBaseline(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, JSON.stringify(x)])));
    });
  }, [sb]);

  const values: Record<string, unknown> = { mode, minutes, hours, profile, retentionDays, taskKeepDays, cancelledKeepDays, scoreRules, autoCloseHours, bookingTemplates, sensitiveKeywords, sensitiveDays, autoNotices, channels };
  const keyDirty = (k: string) => baseline !== null && baseline[k] !== JSON.stringify(values[k]);
  const cardDirty = (id: keyof typeof CORE_CARDS) => CORE_CARDS[id].keys.some(keyDirty);
  const coreDirty = Object.keys(CORE_CARDS).some((id) => cardDirty(id));
  const dirtyUnits = Object.values(units).filter((u) => u.dirty);
  const dirtyLabels = [...Object.keys(CORE_CARDS).filter((id) => cardDirty(id)).map((id) => CORE_CARDS[id].label), ...dirtyUnits.map((u) => u.unit.label)];
  const dirty = dirtyLabels.length > 0;

  async function saveCore(): Promise<string | null> {
    const now = new Date().toISOString();
    const { error } = await sb.from("settings").upsert([
      { key: "ai_mode", value: mode, updated_at: now },
      { key: "fallback_minutes", value: minutes, updated_at: now },
      { key: "business_hours", value: hours, updated_at: now },
      { key: "clinic_profile", value: profile, updated_at: now },
      { key: "media_retention_days", value: Math.max(1, Math.floor(retentionDays) || 90), updated_at: now },
      { key: RETENTION_SETTING_KEYS.taskDays, value: normalizeRetentionDays(taskKeepDays, RETENTION_DEFAULTS.taskDays), updated_at: now },
      { key: RETENTION_SETTING_KEYS.cancelledAppointmentDays, value: normalizeRetentionDays(cancelledKeepDays, RETENTION_DEFAULTS.cancelledAppointmentDays), updated_at: now },
      { key: "auto_close_hours", value: normalizeAutoCloseHours(autoCloseHours), updated_at: now },
      { key: "score_rules", value: normalizeScoreRules(scoreRules), updated_at: now },
      { key: "booking_templates", value: normalizeBookingTemplates(bookingTemplates), updated_at: now },
      { key: AUTO_NOTICE_SETTING_KEY, value: autoNotices, updated_at: now },
      { key: "sensitive_keywords", value: normalizeSensitiveKeywords(sensitiveKeywords.split("\n")), updated_at: now },
      { key: "sensitive_media_retention_days", value: Math.max(1, Math.floor(sensitiveDays) || DEFAULT_SENSITIVE_RETENTION_DAYS), updated_at: now },
    ]);
    if (error) return error.message;
    if (keyDirty("channels")) {
      for (const c of channels) {
        const r = await sb.from("channels").update({ ai_mode: c.ai_mode, enabled: c.enabled }).eq("id", c.id);
        if (r.error) return r.error.message;
      }
    }
    setBaseline(Object.fromEntries(Object.entries(values).map(([k, x]) => [k, JSON.stringify(x)])));
    return null;
  }

  /** ปุ่มเดียวบันทึกทุกการ์ดที่มีการแก้ไข */
  async function saveAll() {
    setSaving(true);
    const errors: string[] = [];
    // ค่าทั่วไปในตาราง settings แก้ได้เฉพาะ admin (agent เห็นแบบอ่านอย่างเดียว)
    if (coreDirty && isAdmin) {
      const e = await saveCore();
      if (e) errors.push(`ตั้งค่าทั่วไป: ${e}`);
    }
    for (const { unit } of dirtyUnits) {
      const e = await unit.save();
      if (e) errors.push(`${unit.label}: ${e}`);
    }
    setSaving(false);
    setSaved(errors.length ? `บันทึกไม่สำเร็จ — ${errors.join(" · ")}` : "บันทึกแล้ว ✓");
    if (!errors.length) setTimeout(() => setSaved(""), 3000);
  }

  // ออกจากหน้าโดยยังไม่บันทึก: เตือนก่อน
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const tabDirty = (t: SettingsTab) => Object.entries(CORE_CARDS).some(([id, c]) => c.tab === t && cardDirty(id)) || dirtyUnits.some((u) => u.unit.tab === t);
  const tabAlert = (t: SettingsTab) => Object.values(alerts).some((a) => a.tab === t && a.on);
  const dirtySections = tabs.filter(([k]) => tabDirty(k));
  const setDay = (d: number, v: [string, string] | null) => setHours({ ...hours, days: { ...hours.days, [d]: v } });
  const stats = summarizeUsage(usage);
  const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // หมวดที่ไม่มีสิทธิ์ไม่ถูก render เลย (ไม่โหลดข้อมูลของหมวดนั้น)
  const panel = (t: SettingsTab, children: React.ReactNode) => !sections.includes(t) ? null : (
    <div className="settings-panel" role="tabpanel" id={`section-${t}`} aria-labelledby={`sectionbtn-${t}`} hidden={tab !== t}>
      <h1 className="settings-section-title">{tabs.find(([k]) => k === t)?.[1]}</h1>
      {children}
    </div>
  );

  return (
    <SettingsRoleContext.Provider value={role}>
    <SettingsContext.Provider value={ctx}>
      <div className="page settings-page">
        <div className="settings-layout">
          <nav className="settings-nav" aria-label="หมวดการตั้งค่า">
            <div className="settings-nav-title">ตั้งค่า</div>
            <div role="tablist" aria-orientation="vertical" className="settings-nav-list">
              {tabs.map(([k, label]) => (
                <button key={k} id={`sectionbtn-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls={`section-${k}`}
                  className={tab === k ? "on" : ""} onClick={() => pickTab(k)}>
                  <span className="settings-nav-label">{label}</span>
                  {tabAlert(k) && <i className="tab-dot red" aria-label="มีสิ่งผิดปกติ" />}
                  {tabDirty(k) && <i className="tab-dot yellow" aria-label="มีการแก้ไขที่ยังไม่บันทึก" />}
                </button>
              ))}
            </div>
          </nav>

          <div className="settings-content">
            {panel("overview", (
              <>
                <HealthPanel initial={preview?.health} />
                <LineUsagePanel initial={preview?.usage} />
                <SetGroup title="การใช้ AI" area="aiUsage" info={`ค่าใช้จ่ายโดยประมาณ รวม embedding คิดที่ 1 USD = ${USD_TO_THB} บาท ยอดจริงดูที่หน้า billing ของ OpenAI${stats.unpricedModels.length ? ` · ไม่รวมโมเดลที่ไม่รู้ราคา: ${stats.unpricedModels.join(", ")}` : ""}`}>
                  <SetLine label="วันนี้" desc="จำนวนครั้งที่เรียก LLM · ค่าใช้จ่ายโดยประมาณ">
                    <b>{stats.todayCalls.toLocaleString("th-TH")} ครั้ง · ~{baht(stats.todayCostThb)} บาท</b>
                  </SetLine>
                  <SetLine label="เดือนนี้" desc="ตั้งแต่วันที่ 1">
                    <b>{stats.monthCalls.toLocaleString("th-TH")} ครั้ง · ~{baht(stats.monthCostThb)} บาท</b>
                  </SetLine>
                </SetGroup>
                {can("priceAlerts") && <PriceAlerts />}
              </>
            ))}

            {panel("ai", (
              <>
                {can("aiModels") && <AiModelsPanel initial={preview?.models} />}
                <SetGroup title="โหมด AI ทั้งระบบ" area="aiMode" dirty={cardDirty("mode")} info="ตั้งแยกรายช่องทาง (ด้านล่าง) และรายแชท (ในหน้าแชท) ได้ — รายแชทสำคัญที่สุด">
                  <SetLine label="โหมด" desc="ใช้กับทุกช่องทางที่ไม่ได้ตั้งแยก">
                    <div className="mode-cards" role="radiogroup" aria-label="โหมด AI ทั้งระบบ">
                      {MODES.map((m) => (
                        <button key={m} type="button" role="radio" aria-checked={mode === m} className={`mode-card ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>
                          <b>{AI_MODE_LABEL[m]}</b>
                          <span className="small">{AI_MODE_HINT[m]}</span>
                        </button>
                      ))}
                    </div>
                  </SetLine>
                  <SetLine label="รอคนตอบก่อน" desc="โหมด “คนตอบก่อน”: AI ตอบแทนเมื่อไม่มีใครตอบภายในเวลานี้" htmlFor="set-minutes">
                    <span className="inline-field"><input id="set-minutes" className="w-num" type="number" min={1} max={120} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /> นาที</span>
                  </SetLine>
                </SetGroup>
                <SetGroup title="รายช่องทาง" area="channels" dirty={cardDirty("channels")} info="โหมด AI ของแต่ละช่องทาง ว่าง = ตามโหมดทั้งระบบ">
                  {channels.length === 0 && <p className="muted small">ยังไม่มีช่องทาง</p>}
                  {channels.map((c, i) => (
                    <SetLine key={c.id} label={c.name} desc={CHANNEL_LABEL[c.type]}>
                      <div className="row channel-controls">
                        <select value={c.ai_mode ?? ""} aria-label={`โหมด AI ของ ${c.name}`} onChange={(e) => {
                          const next = [...channels]; next[i] = { ...c, ai_mode: (e.target.value || null) as AiMode | null }; setChannels(next);
                        }}>
                          <option value="">ตามทั้งระบบ</option>
                          {MODES.map((m) => <option key={m} value={m}>{AI_MODE_LABEL[m]}</option>)}
                        </select>
                        <Switch checked={c.enabled} label="เปิดใช้" onChange={(v) => {
                          const next = [...channels]; next[i] = { ...c, enabled: v }; setChannels(next);
                        }} />
                      </div>
                    </SetLine>
                  ))}
                </SetGroup>
                <SetGroup title="บุคลิกการตอบ" area="persona" dirty={cardDirty("persona")}>
                  <SetLine label="ชื่อคลินิก" desc="AI ใช้เรียกตัวเองและในข้อความนัด" htmlFor="set-clinic-name">
                    <input id="set-clinic-name" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
                  </SetLine>
                  <SetLine label="โทน/สำนวน" desc="เช่น สุภาพ เป็นกันเอง ลงท้ายค่ะ" htmlFor="set-tone">
                    <textarea id="set-tone" rows={3} value={profile.tone} onChange={(e) => setProfile({ ...profile, tone: e.target.value })} />
                  </SetLine>
                </SetGroup>
              </>
            ))}

            {panel("chat", (
              <>
                <SetGroup title="เวลาทำการ" area="businessHours" dirty={cardDirty("hours")} info="นอกเวลาทำการ โหมด “คนตอบก่อน” จะให้ AI ตอบทันที และเกณฑ์คะแนนนับเวลาเฉพาะช่วงนี้">
                  {DAY_ORDER.map((d) => {
                    const r = hours.days[d];
                    return (
                      <SetLine key={d} label={DAY[d]}>
                        <div className="business-hours-row">
                          <Switch checked={!!r} label={r ? "เปิด" : "ปิด"} onChange={(on) => setDay(d, on ? ["08:00", "18:00"] : null)} />
                          {r && (
                            <span className="business-hours-times">
                              <input type="time" aria-label={`${DAY[d]} เปิด`} value={r[0]} onChange={(e) => setDay(d, [e.target.value, r[1]])} />–
                              <input type="time" aria-label={`${DAY[d]} ปิด`} value={r[1]} onChange={(e) => setDay(d, [r[0], e.target.value])} />
                            </span>
                          )}
                        </div>
                      </SetLine>
                    );
                  })}
                  <p className="set-other-note">ใช้กับ AI ตอบแชทและเกณฑ์คะแนนเท่านั้น — ช่วงเวลาให้คนไข้เลือกตอนนัดตั้งแยกที่ “เวลาเปิดคลินิก” (หมวดนัดหมาย) เป็นข้อมูลคนละชุด</p>
                </SetGroup>
                <SetGroup title="ย้ายไปเสร็จแล้วอัตโนมัติ" area="autoClose" dirty={cardDirty("autoclose")}>
                  <SetLine label="ลูกค้าเงียบเกิน" desc={`เราตอบล่าสุดแล้วลูกค้าไม่ตอบ · 0 = ปิด · ไม่ย้ายแชทที่มีแท็ก ${AUTO_CLOSE_EXEMPT_TAGS.join(" หรือ ")} หรือป้าย “ต้องให้คนตอบ”`} htmlFor="set-autoclose">
                    <span className="inline-field"><input id="set-autoclose" className="w-num" type="number" min={0} max={8760} value={autoCloseHours} onChange={(e) => setAutoCloseHours(Number(e.target.value))} /> ชั่วโมง</span>
                  </SetLine>
                </SetGroup>
                <TagSettings initialTags={preview?.tags} initialRules={preview?.tagRules} />
                <SetGroup title="ข้อความแจ้งลูกค้าอัตโนมัติ" area="sensitive" dirty={cardDirty("notices")} info="ส่งครั้งเดียวต่อแชท เป็นภาษาของลูกค้า">
                  <SetLine label="ลูกค้าต่างชาติ" desc="แจ้งว่าพิมพ์ภาษาของตัวเองได้" htmlFor="set-notice-language">
                    <input id="set-notice-language" type="checkbox" checked={autoNotices.language} onChange={(e) => setAutoNotices({ ...autoNotices, language: e.target.checked })} />
                  </SetLine>
                  <SetLine label="แชทลับ" desc="แจ้งว่าใครเปิดดูแชทได้" htmlFor="set-notice-sensitive">
                    <input id="set-notice-sensitive" type="checkbox" checked={autoNotices.sensitive} onChange={(e) => setAutoNotices({ ...autoNotices, sensitive: e.target.checked })} />
                  </SetLine>
                </SetGroup>
                <SetGroup title="แชทลับ" area="sensitive" dirty={cardDirty("sensitive")} info="ติดแล้วไม่หายเอง เอาออกได้เฉพาะ admin ในห้องแชท">
                  <SetLine label="คำสำคัญ" desc="บรรทัดละคำ ข้อความลูกค้าที่มีคำเหล่านี้จะถูกตั้งเป็นแชทลับ" htmlFor="set-sensitive">
                    <textarea id="set-sensitive" rows={6} value={sensitiveKeywords} onChange={(e) => setSensitiveKeywords(e.target.value)} />
                  </SetLine>
                  <SetLine label="ลบรูปในแชทลับหลัง" desc="นับจากวันที่ส่งรูป" htmlFor="set-sensitive-days">
                    <span className="inline-field"><input id="set-sensitive-days" className="w-num" type="number" min={1} value={sensitiveDays} onChange={(e) => setSensitiveDays(Number(e.target.value))} /> วัน</span>
                  </SetLine>
                </SetGroup>
              </>
            ))}

            {panel("appointments", (
              <AppointmentSettings initial={preview?.appointments}>
                <SetGroup title="ข้อความการจอง" area="bookingTemplates" dirty={cardDirty("booking")} info="ระบบแทนค่าในวงเล็บปีกกาให้ และแปลตามภาษาลูกค้าตอนส่ง เว้นว่างแล้วบันทึกจะกลับเป็นค่าเริ่มต้น">
                  {(Object.keys(BOOKING_TEMPLATE_LABEL) as (keyof BookingTemplates)[]).map((key) => {
                    const [name, vars] = splitBookingLabel(BOOKING_TEMPLATE_LABEL[key]);
                    return (
                      <SetLine key={key} label={name} desc={vars} htmlFor={`booking-${key}`}>
                        <textarea id={`booking-${key}`} rows={2} value={bookingTemplates[key]} onChange={(e) => setBookingTemplates({ ...bookingTemplates, [key]: e.target.value })} />
                      </SetLine>
                    );
                  })}
                </SetGroup>
              </AppointmentSettings>
            ))}

            {panel("staff", meId ? <StaffClient meId={meId} embedded /> : null)}
            {panel("team", (
              <>
                <SetGroup title="เกณฑ์คะแนนเจ้าหน้าที่" area="scoring" dirty={cardDirty("score")} info="นับเวลาเฉพาะเวลาทำการ ตอบช้ากว่าขั้นสุดท้ายได้ 0 คะแนน">
                  {scoreRules.speed.map((tier, i) => (
                    <SetLine key={i} label={`ความเร็ว ขั้นที่ ${i + 1}`} desc="ตอบภายใน (นาที) ได้กี่คะแนน">
                      <span className="inline-field">
                        ตอบภายใน
                        <input className="w-num" type="number" min={0} value={tier.maxSeconds / 60} aria-label={`นาทีของขั้นที่ ${i + 1}`} onChange={(e) => {
                          const speed = [...scoreRules.speed];
                          speed[i] = { ...tier, maxSeconds: Number(e.target.value) * 60 };
                          setScoreRules({ ...scoreRules, speed });
                        }} /> นาที ได้
                        <input className="w-num" type="number" min={0} step={0.5} value={tier.points} aria-label={`คะแนนของขั้นที่ ${i + 1}`} onChange={(e) => {
                          const speed = [...scoreRules.speed];
                          speed[i] = { ...tier, points: Number(e.target.value) };
                          setScoreRules({ ...scoreRules, speed });
                        }} /> คะแนน
                      </span>
                    </SetLine>
                  ))}
                  <SetLine label="คำตอบสั้น" desc="สั้นกว่านี้ได้คะแนนครึ่งเดียว" htmlFor="set-short">
                    <span className="inline-field"><input id="set-short" className="w-num" type="number" min={0} value={scoreRules.shortChars} onChange={(e) => setScoreRules({ ...scoreRules, shortChars: Number(e.target.value) })} /> ตัวอักษร</span>
                  </SetLine>
                  <SetLine label="ข้อความถูกกดดาว" desc="คะแนนพิเศษต่อข้อความ" htmlFor="set-star">
                    <span className="inline-field"><input id="set-star" className="w-num" type="number" min={0} step={0.5} value={scoreRules.starPoints} onChange={(e) => setScoreRules({ ...scoreRules, starPoints: Number(e.target.value) })} /> คะแนน</span>
                  </SetLine>
                  <SetLine label="กดเสร็จแล้ว" desc="คนที่ตอบล่าสุดได้คะแนน" htmlFor="set-close">
                    <span className="inline-field"><input id="set-close" className="w-num" type="number" min={0} step={0.5} value={scoreRules.closePoints} onChange={(e) => setScoreRules({ ...scoreRules, closePoints: Number(e.target.value) })} /> คะแนน</span>
                  </SetLine>
                </SetGroup>
                <SetGroup title="การเก็บรูปภาพ" area="retention" dirty={cardDirty("retention")} info="ข้อความยังอยู่ แต่รูปจะขึ้นว่า “รูปถูกลบตามนโยบายเก็บข้อมูล” การลบกู้คืนไม่ได้ รูปที่ใช้บ่อยไม่ถูกลบ">
                  <SetLine label="ลบรูปในแชทเมื่อเก่ากว่า" desc="ลบอัตโนมัติ กู้คืนไม่ได้" htmlFor="set-retention">
                    <span className="inline-field"><input id="set-retention" className="w-num" type="number" min={1} max={3650} value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} /> วัน</span>
                  </SetLine>
                </SetGroup>
                <SetGroup title="การเก็บงานและนัดยกเลิก" area="dataRetention" dirty={cardDirty("dataRetention")}
                  info={`ซ่อนทันที ลบถาวรเมื่อพ้นระยะ (ทุกวัน 03:00 ชุดละ ≤ 500 แถว) ก่อนลบเก็บตัวเลขสรุปรายเดือนไว้ รายงานย้อนหลังยังได้ตัวเลขเดิม · ต่ำสุด ${RETENTION_MIN_DAYS} วัน`}>
                  <SetLine label="งานที่เสร็จแล้ว" desc="ซ่อนเมื่อแชทปิด · ลบพร้อมคอมเมนต์ในงานเมื่อแชทปิดครบระยะ (งานค้างไม่ถูกลบ)" htmlFor="set-task-keep">
                    <span className="inline-field"><input id="set-task-keep" className="w-num" type="number" min={RETENTION_MIN_DAYS} max={RETENTION_MAX_DAYS} value={taskKeepDays} onChange={(e) => setTaskKeepDays(Number(e.target.value))} /> วันหลังปิดแชท</span>
                  </SetLine>
                  <SetLine label="นัดที่ยกเลิก" desc="ซ่อนจากพรุ่งนี้/วันนี้/กล่องขวา · ลบเมื่อเลยวันนัดครบระยะ (นัดสถานะอื่นไม่ถูกลบ)" htmlFor="set-cancel-keep">
                    <span className="inline-field"><input id="set-cancel-keep" className="w-num" type="number" min={RETENTION_MIN_DAYS} max={RETENTION_MAX_DAYS} value={cancelledKeepDays} onChange={(e) => setCancelledKeepDays(Number(e.target.value))} /> วันหลังวันนัด</span>
                  </SetLine>
                  <RetentionRuns initial={preview?.retentionRuns} />
                </SetGroup>
                {can("audit") && <AuditLog initial={preview?.audit} />}
              </>
            ))}
            {panel("healthbook", <><HealthBookSettings /><RxCaptureSettings /><PointsSettings /></>)}
            {panel("display", <DisplaySettings />)}
          </div>
        </div>

        <div className={`settings-savebar ${dirty ? "dirty" : ""}`} role="region" aria-label="บันทึกการตั้งค่า">
          <button className="btn primary" onClick={saveAll} disabled={saving || baseline === null || !dirty}>{saving ? "กำลังบันทึก…" : "บันทึกการตั้งค่า"}</button>
          {dirty
            ? <span className="settings-dirty" title={dirtyLabels.join(", ")}>● มีการแก้ไขที่ยังไม่บันทึก ({dirtySections.length} หมวด: {dirtySections.map(([, l]) => l).join(", ")})</span>
            : <span className={saved.startsWith("บันทึกไม่สำเร็จ") ? "error small" : "muted small"}>{saved || "บันทึกแล้วทั้งหมด"}</span>}
          {dirty && saved.startsWith("บันทึกไม่สำเร็จ") && <span className="error small">{saved}</span>}
        </div>
      </div>
    </SettingsContext.Provider>
    </SettingsRoleContext.Provider>
  );
}

/** "ยืนยันนัด ใช้ {บริการ} {วัน}" → ["ยืนยันนัด", "ใช้ {บริการ} {วัน}"] */
function splitBookingLabel(label: string): [string, string | undefined] {
  const i = label.indexOf(" ใช้ ");
  return i < 0 ? [label, undefined] : [label.slice(0, i), label.slice(i + 1)];
}
