"use client";

import { useState } from "react";
import { channelLabel } from "@/lib/push-rules";
import type { DepositLinkSuggestion } from "@/lib/conversation-appointments";
import { LANGUAGE_NAME } from "@/lib/translate-names";
import type { Conversation } from "@/lib/types";
import { AvatarImg } from "../avatar-img";
import { Icon } from "../icons";
import type { ApptSummary } from "./mobile-chat";

/**
 * กล่อง "ข้อมูลลูกค้า" ตามแบบ (คอม: ชื่อ → แท็ก + แชทลับ → ตารางข้อมูล · มือถือ: ชื่อ + แท็ก + สิทธิ → ปุ่มโทร/ทำนัด → ผู้ติดต่อ)
 * แสดงเฉพาะข้อมูลที่มีจริง ไม่เดา ไม่โชว์ช่องว่าง · ข้อมูลคนไข้เห็นเฉพาะเจ้าหน้าที่ ไม่ส่งให้ AI
 */
export function CustomerCard({ conversation: c, patient, facts, blurred, tags, lockSwitch, onNewAppointment, linkSuggestions = [], isAdmin = false }: {
  conversation: Conversation;
  patient: ApptSummary["patient"];
  /** จากการมาตรวจครั้งล่าสุดใน iService (ไม่มี = ไม่แสดง) */
  facts?: { rights: string | null; age: number | null };
  blurred: boolean;
  /** แท็ก + ปุ่มเพิ่มแท็ก */
  tags?: React.ReactNode;
  /** สวิตช์แชทลับ (คอม) */
  lockSwitch?: React.ReactNode;
  onNewAppointment?: () => void;
  /** ใบเสร็จหักมัดจำแล้ว HN ในใบเสร็จยังไม่ผูกกับแชทนี้ (แอดมินยืนยันเอง ไม่ผูกอัตโนมัติ) */
  linkSuggestions?: DepositLinkSuggestion[];
  isAdmin?: boolean;
}) {
  const ct = c.contacts;
  const hn = patient?.hn ?? ct?.hn ?? null;
  const name = patient?.name || ct?.patient_full_name || ct?.display_name || "ลูกค้า";
  const platformName = ct?.platform_name || ct?.display_name || null;
  const phone = (patient?.phone ?? "").replace(/\D/g, "");
  const [language, setLanguage] = useState(ct?.language || "th");
  const [langBusy, setLangBusy] = useState(false);
  const [langErr, setLangErr] = useState("");
  const lang = language !== "th" ? (LANGUAGE_NAME[language] ?? language) : null;
  async function changeLanguage(next: string) {
    const prev = language;
    setLanguage(next); setLangBusy(true); setLangErr("");
    const res = await fetch(`/api/conversations/${c.id}/contact`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: next }) });
    setLangBusy(false);
    if (!res.ok) { setLanguage(prev); setLangErr(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "เปลี่ยนภาษาไม่สำเร็จ"); }
  }
  const langSelect = (
    <select className="cust-lang" aria-label="ภาษาของลูกค้า" value={language} disabled={langBusy} onChange={(e) => changeLanguage(e.target.value)}>
      {!LANGUAGE_NAME[language] && <option value={language}>{language}</option>}
      {Object.entries(LANGUAGE_NAME).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
    </select>
  );
  const relative = patient?.role === "relative";
  // ผู้ติดต่อ = คนที่คุยในแชท เมื่อไม่ใช่คนไข้เอง
  const contact = relative && platformName && platformName !== name ? `${platformName} (ญาติ/คนดูแล)` : null;
  const rights = hn && facts?.rights ? facts.rights : null;
  const sub = [hn ? `HN ${hn}` : null, hn && facts?.age != null ? `${facts.age} ปี` : null, lang ? `ภาษา${lang}` : null].filter(Boolean).join(" · ");
  const ch = c.channels?.type ?? "";
  return (
    <div className={`cust-card ${blurred ? "sensitive-blur" : ""}`}>
      <div className="cust-head">
        <AvatarImg className="avatar cust-avatar" url={ct?.avatar_url} name={name} size={48} span />
        <div className="cust-name">
          <b className={name.length > 18 ? "long" : undefined} title={name}>{name}</b>
          {sub && <span className="cust-sub">{sub}</span>}
          {tags && <div className="cust-tags m-only">{tags}</div>}
        </div>
        {rights && <span className="rights-chip m-only">{rights}</span>}
      </div>

      {(tags || lockSwitch) && <div className="cust-tagrow d-only"><div className="cust-tags">{tags}</div>{lockSwitch}</div>}

      <dl className="cust-grid d-only">
        {rights && (<><dt>สิทธิ</dt><dd className="one"><span className="rights-chip one-line" title={rights}>{rights}</span></dd></>)}
        {contact && (<><dt>ผู้ติดต่อ</dt><dd className="one">{contact}</dd></>)}
        {phone && (<><dt>เบอร์โทร</dt><dd><a href={`tel:${phone}`}>{formatPhone(phone)}</a></dd></>)}
        <dt>ช่องทาง</dt>
        <dd className="cust-channel">
          <span className={`ch-tag ${ch}`}>{channelLabel(c.channels?.type)}</span>
          {platformName && <span className="one">{platformName}</span>}
          {hn && <span className="cust-ok" title="เชื่อมกับคนไข้แล้ว">✓</span>}
        </dd>
        <dt>ภาษา</dt>
        <dd>{langSelect}{langErr && <span className="err small">{langErr}</span>}</dd>
      </dl>

      {(phone || onNewAppointment) && (
        <div className="cust-actions m-only">
          {phone && <a className="cust-call" href={`tel:${phone}`}><Icon name="phone" size={16} />โทร {formatPhone(phone)}</a>}
          {onNewAppointment && <button type="button" className="cust-appt" onClick={onNewAppointment}>ทำนัด</button>}
        </div>
      )}
      {linkSuggestions.map((d) => <LinkSuggestion key={d.id} conversationId={c.id} d={d} isAdmin={isAdmin} />)}
      <div className="cust-lang-row m-only"><span>ภาษา</span>{langSelect}{langErr && <span className="err small">{langErr}</span>}</div>
      <div className="cust-contact m-only">
        {contact && <>ผู้ติดต่อ: <span>{contact}</span> · </>}
        <span className={hn ? "ok" : undefined}>{channelLabel(c.channels?.type)}{hn ? " เชื่อมแล้ว ✓" : ""}</span>
      </div>
    </div>
  );
}

/** "ใบเสร็จ RE… หักมัดจำ DP… ของ HN … — ผูกแชทนี้?" · ยืนยันผูกได้ทุกคน ปุ่ม "ไม่ใช่" จางเมื่อไม่ใช่แอดมิน */
function LinkSuggestion({ conversationId, d, isAdmin }: { conversationId: string; d: DepositLinkSuggestion; isAdmin: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const hn = d.used_hn.replace(/^0+(?=\d)/, "");
  async function act(url: string, body?: Record<string, unknown>) {
    setBusy(true); setErr("");
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r?.ok) return setErr(j.error || "ไม่สำเร็จ");
    setDone(true);
    window.dispatchEvent(new Event("docdesk:appt-reload"));
  }
  if (done) return null;
  const tip = isAdmin ? undefined : "แอดมินเท่านั้นที่ปัดตกได้";
  return (
    <div className="cust-link-suggest" role="status">
      <div>ใบเสร็จ <b>{d.used_receipt_no ?? "–"}</b> หักมัดจำ <b>{d.receipt_no}</b> ของ HN <b>{hn}</b>{d.used_patient_name ? ` ${d.used_patient_name}` : ""} — ผูกแชทนี้กับคนไข้คนนี้?</div>
      <div className="cust-link-actions">
        <button type="button" className="btn primary small" disabled={busy}
          onClick={() => act(`/api/conversations/${conversationId}/patient-link`, { hn: d.used_hn })}>ยืนยันผูก</button>
        <button type="button" className="btn ghost small" disabled={!isAdmin || busy} title={tip}
          onClick={() => act(`/api/deposits/${d.id}/dismiss-link`)}>ไม่ใช่</button>
      </div>
      {err && <div className="error small" role="alert">{err}</div>}
    </div>
  );
}

function formatPhone(d: string) {
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
  return d;
}
