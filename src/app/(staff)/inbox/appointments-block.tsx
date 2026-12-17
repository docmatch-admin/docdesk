"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useLiveChannel } from "@/lib/use-live-channel";
import { chatBundle } from "@/lib/chat-bundle";
import { AppointmentDrawer } from "../appointments/appointment-drawer";
import { AppointmentForm, deliveryText, EMPTY_DRAFT, type SaveResult } from "../appointments/appointment-form";
import type { LinkedAccountRow } from "../appointments/linked-accounts";
import { maskPhone, shortHn } from "../appointments/new-appointment";
import { AppointmentsSideView, LinkManager, type SideGroup } from "./appointments-side-view";
import { summarize, type ApptSummary } from "./mobile-chat";

/**
 * นัดครั้งต่อไปของแชทนี้ ใช้ฟอร์มเดียวกับหน้านัดหมาย
 * แชท (บัญชี) ผูกได้หลาย HN: แสดงนัดแยกตามคนไข้ ทำนัดให้ HN ไหนเติม HN ชื่อ เบอร์ของคนนั้น ยังไม่ผูกให้กรอกเอง
 */
export function AppointmentsBlock({ conversationId, contactName, blurred, isAdmin, onChanged, onMessage, onSummary, footer }: {
  conversationId: string;
  isAdmin: boolean;
  contactName: string | null;
  blurred: boolean;
  onChanged: () => void;
  onMessage: (msg: string) => void;
  /** นัดที่ยังไม่ถึงทั้งหมด + นัดที่ใกล้สุด (แถบ "นัดถัดไป" และป้ายบนแท็บนัดในมือถือ) */
  onSummary?: (s: ApptSummary) => void;
  /** ท้ายการ์ดนัด (ผลแล็บล่าสุด) */
  footer?: React.ReactNode;
}) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [groups, setGroups] = useState<SideGroup[]>([]);
  // ทำนัดให้ HN ไหน (null = กรอกเอง) undefined = ไม่ได้เปิดฟอร์ม
  const [creatingFor, setCreatingFor] = useState<string | null | undefined>(undefined);
  // ปุ่มจากกล่องข้อมูลลูกค้า: "ทำนัด" (มือถือ) และ "แก้ไขการเชื่อมคนไข้" (คอม)
  useEffect(() => {
    const onNew = () => setCreatingFor((cur) => (cur !== undefined ? cur : null));
    // ปุ่มโซ่สลับเปิด/ปิดหน้าต่างจัดการการผูก · ตำแหน่งอ้างอิงจากปุ่ม
    const onLink = (e: Event) => {
      const r = (e as CustomEvent<{ rect?: DOMRect }>).detail?.rect;
      if (r) setAnchor({ top: r.bottom, right: r.right });
      setLinking((v) => !v);
    };
    window.addEventListener("docdesk:new-appt", onNew);
    window.addEventListener("docdesk:link-hn", onLink);
    return () => { window.removeEventListener("docdesk:new-appt", onNew); window.removeEventListener("docdesk:link-hn", onLink); };
  }, []);
  const [open, setOpen] = useState<{ id: string; mode: "view" | "edit" | "cancel" } | null>(null);
  // ผูก HN: พิมพ์ชื่อ เบอร์ หรือ HN → เลือกคนจากรายการ → ตรวจชื่อจาก iService อีกครั้ง → ยืนยัน
  const [linking, setLinking] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const [hnInput, setHnInput] = useState("");
  const [preview, setPreview] = useState<{ hn: string; name: string } | null>(null);
  const [linkErr, setLinkErr] = useState("");
  const [found, setFound] = useState<{ hn: string; name: string; phone?: string }[] | null>(null);
  const [searching, setSearching] = useState(false);
  const sbLink = useMemo(() => supabaseBrowser(), []);

  useEffect(() => {
    if (!linking) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setLinking(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [linking]);

  // ค้นอัตโนมัติหลังหยุดพิมพ์ 300ms (ชื่อต้องอย่างน้อย 2 ตัว) · เลือกคนแล้ว (มี preview) ไม่ค้นซ้ำ
  useEffect(() => {
    const q = hnInput.trim();
    if (!linking || preview || !q || (/[^\d\s-]/.test(q) && q.length < 2)) { setFound(null); return; }
    let alive = true;
    const t = setTimeout(async () => {
      setSearching(true);
      const { data, error } = await sbLink.functions.invoke("iservice", { body: { action: "patients", q } });
      if (!alive) return;
      setSearching(false);
      if (error) { setLinkErr("เชื่อมต่อ iService ไม่สำเร็จ — ลองใหม่อีกครั้ง"); setFound(null); return; }
      setLinkErr("");
      setFound(((data as { patients?: { hn: string; name: string; phone?: string }[] } | null)?.patients ?? []).slice(0, 8));
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [hnInput, linking, preview, sbLink]);

  const load = useCallback(async () => {
    const res = await fetch(`/api/conversations/${conversationId}/appointments`);
    if (!res.ok) return;
    const j = await res.json();
    const g = (j.groups ?? []) as SideGroup[];
    setGroups(g);
    onSummary?.(summarize(g, j.linkSuggestions ?? []));
  }, [conversationId, onSummary]);
  // กล่องข้อมูลลูกค้ายืนยัน/ปัดตกคำแนะนำผูก HN แล้ว: โหลดใหม่
  useEffect(() => {
    const onReload = () => { void load(); };
    window.addEventListener("docdesk:appt-reload", onReload);
    return () => window.removeEventListener("docdesk:appt-reload", onReload);
  }, [load]);

  useEffect(() => {
    setGroups([]); setCreatingFor(undefined); setOpen(null);
    setLinking(false); setHnInput(""); setPreview(null); setLinkErr("");
    // ตอนเปิดแชทใช้ข้อมูลชุดเดียวกับห้องแชท (ไม่ยิงแยก)
    let alive = true;
    chatBundle(conversationId).then((b) => {
      if (!alive) return;
      if (!b?.appointments) return void load();
      const g = (b.appointments.groups ?? []) as SideGroup[];
      setGroups(g);
      onSummary?.(summarize(g, b.appointments.linkSuggestions ?? []));
    });
    return () => { alive = false; };
  }, [conversationId, load]);
  useLiveChannel(sb, `appt-${conversationId}`,
    (ch) => ch.on("postgres_changes", { event: "*", schema: "public", table: "appointments", filter: `conversation_id=eq.${conversationId}` }, () => load()),
    () => load());

  function saved(r: SaveResult) {
    setCreatingFor(undefined);
    onMessage(r.delivery ? `บันทึกนัดแล้ว · ${deliveryText(r.delivery)}` : "บันทึกนัดแล้ว");
    load();
    onChanged();
  }

  async function checkHn(e: React.FormEvent) {
    e.preventDefault();
    const q = hnInput.trim();
    // พิมพ์ชื่อแล้วกด Enter: เลือกจากรายการแทน (ผลเดียวเลือกให้เลย)
    if (/[^\d\s-]/.test(q)) { if (found?.length === 1) await pickHn(found[0].hn); return; }
    await pickHn(q);
  }

  /** เลือกคน: ดึงชื่อจาก iService ตาม HN อีกครั้งให้ตรวจก่อนยืนยัน */
  async function pickHn(hn: string) {
    setLinkErr(""); setPreview(null); setFound(null);
    const res = await fetch(`/api/conversations/${conversationId}/patient-link?hn=${encodeURIComponent(hn.trim())}`);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setLinkErr(j.error ?? "ค้นไม่สำเร็จ");
    setPreview(j as { hn: string; name: string });
  }

  async function confirmLink() {
    if (!preview) return;
    const res = await fetch(`/api/conversations/${conversationId}/patient-link`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hn: preview.hn }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setLinkErr(j.error ?? "ผูกไม่สำเร็จ");
    setLinking(false); setPreview(null); setHnInput("");
    onMessage(j.alreadyLinked ? `แชทนี้ผูกกับ HN ${preview.hn} ไว้แล้ว` : `ผูกแชทกับ HN ${preview.hn} แล้ว`);
    load(); onChanged();
  }

  /** ยกเลิกการผูกรายแถว (แชท + HN) */
  async function unlink(target: string, hn: string) {
    const res = await fetch(`/api/conversations/${target}/patient-link?hn=${encodeURIComponent(hn)}`, { method: "DELETE" });
    const j = await res.json().catch(() => ({}));
    onMessage(res.ok ? (target === conversationId ? `ยกเลิกการผูก HN ${hn} แล้ว` : "ยกเลิกการผูกบัญชีแล้ว") : j.error ?? "ยกเลิกไม่สำเร็จ");
    load(); onChanged();
  }

  async function patchLink(target: string, body: Record<string, unknown>, ok: string) {
    const r = await fetch(`/api/conversations/${target}/patient-link`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    onMessage(r.ok ? ok : (await r.json().catch(() => ({}))).error ?? "บันทึกไม่สำเร็จ");
    load(); onChanged();
  }

  const target = creatingFor ? groups.find((g) => g.hn === creatingFor) : null;
  const initial = { ...EMPTY_DRAFT, hn: target?.hn ?? "", patient_name: target?.name ?? (creatingFor === null && !groups.some((g) => g.hn) ? contactName ?? "" : ""), phone: target?.phone ?? "" };

  return (
    <>
      <AppointmentsSideView
        isAdmin={isAdmin} groups={groups} blurred={blurred} creating={creatingFor !== undefined}
        onCreate={(hn) => setCreatingFor(creatingFor !== undefined ? undefined : hn)}
        onUnlink={(hn) => unlink(conversationId, hn)}
        onPrimary={(hn) => patchLink(conversationId, { primary_hn: hn }, `ตั้ง HN ${hn} เป็นหลักแล้ว`)}
        onRelation={(a: LinkedAccountRow, relation, hn) => patchLink(a.conversation_id, { relation, hn }, "แก้ป้ายบัญชีแล้ว")}
        onDetach={(a, hn) => unlink(a.conversation_id, hn)}
        onOpen={(id) => setOpen({ id, mode: "view" })} onEdit={(id) => setOpen({ id, mode: "edit" })}
        onCancel={(id) => setOpen({ id, mode: "cancel" })} footer={footer}>
        {creatingFor !== undefined && (
          <AppointmentForm key={creatingFor ?? "none"} compact initial={initial} conversationId={conversationId} onCancel={() => setCreatingFor(undefined)} onSaved={saved} />
        )}
      </AppointmentsSideView>
      {linking && typeof document !== "undefined" && createPortal(
        <div className="link-pop" role="dialog" aria-label="จัดการการผูก HN"
          style={{ top: (anchor?.top ?? 64) + 6, right: Math.max(8, window.innerWidth - (anchor?.right ?? window.innerWidth - 8)) }}>
          <LinkManager props={{
            isAdmin, groups, creating: false, onCreate: () => {},
            onUnlink: (hn) => unlink(conversationId, hn),
            onPrimary: (hn) => patchLink(conversationId, { primary_hn: hn }, `ตั้ง HN ${hn} เป็นหลักแล้ว`),
            onRelation: (a: LinkedAccountRow, relation, hn) => patchLink(a.conversation_id, { relation, hn }, "แก้ป้ายบัญชีแล้ว"),
            onDetach: (a, hn) => unlink(a.conversation_id, hn),
            onOpen: () => {}, onEdit: () => {}, onCancel: () => {},
          }}>
          <div className="appt-link-box">
              <form className="row" onSubmit={checkHn}>
                <input type="search" style={{ flex: 1, width: "auto", minWidth: 0 }} placeholder="ชื่อ, HN หรือเบอร์โทร" aria-label="ค้นหาคนไข้เพื่อผูก HN" value={hnInput} onChange={(e) => { setHnInput(e.target.value); setPreview(null); }} />
                <button className="btn ghost small" disabled={!hnInput.trim()}>ค้นหา</button>
              </form>
              {searching && !found && <div className="muted small">กำลังค้นใน iService…</div>}
              {found && !preview && (found.length ? (
                <div className="appt-pick-list" role="listbox" aria-label="คนไข้ที่ตรง">
                  {found.map((p) => (
                    <button type="button" key={p.hn} className="appt-pick" role="option" aria-selected={false} onClick={() => pickHn(p.hn)}>
                      <span className="appt-pick-name">{p.name}</span>
                      <span className="appt-pick-hn">HN {shortHn(p.hn)}{p.phone ? ` · ${maskPhone(p.phone)}` : ""}</span>
                    </button>
                  ))}
                </div>
              ) : <div className="muted small">ไม่พบคนไข้ที่ตรง</div>)}
              {preview && (
                <div className="row">
                  <span className="small">ชื่อใน HIS: <b>{preview.name}</b> · HN {shortHn(preview.hn)}</span>
                  <button type="button" className="btn primary small" onClick={confirmLink}>ยืนยันผูก</button>
                </div>
              )}
              {linkErr && <div className="error small" role="alert">{linkErr}</div>}
            </div>
          </LinkManager>
        </div>,
        document.body,
      )}
      {open && (
        <AppointmentDrawer id={open.id} canOpenChat={false} isAdmin={isAdmin} initialMode={open.mode} onClose={() => setOpen(null)}
          onChanged={(m) => { if (m) onMessage(m); load(); onChanged(); }} />
      )}
    </>
  );
}
