"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { bkkDay, dmy, dmyAt, dmyTimeAt } from "@/lib/date-format";
import type { TeachGap } from "@/lib/teach-gaps";
import type { TeachProposal } from "@/lib/teach-rules";
import type { TeachLog } from "@/lib/teach-store";

type Mode = "teach" | "ask";
type CardState = "open" | "saving" | "saved" | "draft" | "cancelled";
interface Entry { key: number; from: "me" | "ai"; mode: Mode; text: string; note?: string | null; proposals?: { p: TeachProposal; state: CardState; error?: string }[] }

const KIND: Record<TeachProposal["kind"], string> = { fact: "ข้อมูล", style: "วิธีตอบ", example: "คำตอบมาตรฐาน" };
const EXAMPLES = ["คลินิกหยุด 31/12/69 ถึง 2/1/70", "ลูกค้าถามที่จอดรถ ให้ส่งแผนที่ด้วย", "มีวัคซีนตัวใหม่เข้าแล้ว"];
const PAGE_SIZE = 10;

async function call<T>(body: object): Promise<T> {
  const res = await fetch("/api/knowledge/teach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "ไม่สำเร็จ ลองใหม่อีกครั้ง");
  return j as T;
}
const errText = (e: unknown) => (e instanceof TypeError ? "เชื่อมต่อไม่ได้ ลองใหม่อีกครั้ง" : e instanceof Error ? e.message : "ไม่สำเร็จ ลองใหม่อีกครั้ง");

/** พิมพ์สอน AI หรือลองถามแบบลูกค้า บันทึกเมื่อแอดมินกดยืนยันเท่านั้น */
export function TeachClient() {
  const [mode, setMode] = useState<Mode>("teach");
  const [log, setLog] = useState<Entry[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);
  const [gaps, setGaps] = useState<TeachGap[]>([]);
  const gap = useRef<TeachGap | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const seq = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" }); }, [log.length, busy]);

  useEffect(() => {
    fetch("/api/knowledge/teach?view=gaps").then((r) => (r.ok ? r.json() : null)).then((j) => setGaps(j?.gaps ?? [])).catch(() => {});
  }, []);
  /** เอาออกจากรายการเมื่อสอนแล้วหรือไม่ต้องสอน */
  const dismissGap = (id: string) => {
    setGaps((l) => l.filter((g) => g.id !== id));
    call({ action: "dismiss_gap", id }).catch(() => {});
  };
  const teachGap = (g: TeachGap) => {
    gap.current = g;
    setMode("teach");
    setText(`ลูกค้าถามว่า "${g.question}" ให้ตอบว่า ${g.staff ? `"${g.staff}"` : ""}`);
    input.current?.focus();
  };

  const add = (e: Omit<Entry, "key">) => setLog((l) => [...l, { ...e, key: ++seq.current }]);
  const setCard = (key: number, i: number, patch: Partial<{ p: TeachProposal; state: CardState; error?: string }>) =>
    setLog((l) => l.map((e) => (e.key === key ? { ...e, proposals: e.proposals?.map((c, n) => (n === i ? { ...c, ...patch } : c)) } : e)));

  async function send() {
    const t = text.trim();
    if (!t || busy) return;
    // พิมพ์สอนเรื่องอื่นแทน: ข้อเดิมยังต้องอยู่ในรายการ
    if (gap.current && !t.includes(gap.current.question)) gap.current = null;
    const history = log.map((e) => ({
      role: e.from === "me" ? "admin" : "ai",
      text: e.mode === "ask" ? `${e.from === "me" ? "(ลองถามแบบลูกค้า)" : "(คำตอบที่ AI ให้ลูกค้า)"} ${e.text}` : [e.text, ...(e.proposals ?? []).map((c) => `เสนอ: ${c.p.title}: ${c.p.content}`)].join("\n"),
    }));
    add({ from: "me", mode, text: t });
    setText("");
    setBusy(true);
    try {
      if (mode === "ask") {
        const r = await call<{ answer: string; needs_human: boolean; note: string | null }>({ action: "ask", text: t });
        add({ from: "ai", mode, text: r.answer || "AI ไม่มีคำตอบเรื่องนี้", note: r.needs_human ? "เรื่องนี้ AI จะส่งให้คนตอบ" : r.note });
      } else {
        const r = await call<{ reply: string; proposals: TeachProposal[] }>({ action: "propose", text: t, history });
        add({ from: "ai", mode, text: r.reply, proposals: r.proposals.map((p) => ({ p, state: "open" })) });
      }
    } catch (e) {
      add({ from: "ai", mode, text: errText(e) });
      setText(t);
    } finally {
      setBusy(false);
    }
  }

  async function save(key: number, i: number, p: TeachProposal) {
    setCard(key, i, { p, state: "saving", error: undefined });
    try {
      const r = await call<{ draft: boolean }>({ action: "save", proposal: p });
      setCard(key, i, { state: r.draft ? "draft" : "saved" });
      setHistoryKey((k) => k + 1);
      if (gap.current) { dismissGap(gap.current.id); gap.current = null; }
    } catch (e) {
      setCard(key, i, { state: "open", error: errText(e) });
    }
  }

  return (
    <div className="teach">
      <section className="card teach-chat" aria-label="สอน AI">
        <div className="teach-log" ref={box} aria-live="polite">
          {log.length === 0 && (
            <div className="teach-empty">
              <b>พิมพ์บอก AI ได้เลย</b>
              {EXAMPLES.map((x) => <button key={x} className="btn ghost" onClick={() => { setMode("teach"); setText(x); }}>{x}</button>)}
            </div>
          )}
          {log.map((e) => (
            <div key={e.key} className={`teach-turn ${e.from}`}>
              {e.text && <div className="teach-bubble">{e.mode === "ask" && <b className="teach-who">{e.from === "me" ? "ลูกค้าถาม" : "AI ตอบลูกค้า"}</b>}{e.text}</div>}
              {e.note && <div className="note">{e.note}</div>}
              {e.proposals?.map((c, i) => (
                <ProposalCard key={i} {...c} onSave={(p) => save(e.key, i, p)} onCancel={() => setCard(e.key, i, { state: "cancelled" })} />
              ))}
            </div>
          ))}
          {busy && <div className="teach-turn ai"><div className="teach-bubble muted">กำลังคิด…</div></div>}
        </div>
        <div className="teach-foot">
          <div className="teach-modes" role="group" aria-label="โหมด">
            <button className={mode === "teach" ? "on" : ""} aria-pressed={mode === "teach"} onClick={() => setMode("teach")}>สอน</button>
            <button className={mode === "ask" ? "on" : ""} aria-pressed={mode === "ask"} onClick={() => setMode("ask")}>ลองถาม</button>
          </div>
          <textarea ref={input} rows={1} value={text} maxLength={1500} aria-label={mode === "teach" ? "สิ่งที่จะสอน AI" : "คำถามแบบลูกค้า"}
            placeholder={mode === "teach" ? "บอกข้อมูลใหม่ หรือแก้คำตอบที่ผิด" : "พิมพ์คำถามแบบลูกค้า"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <button className="btn primary" disabled={busy || !text.trim()} onClick={send}>ส่ง</button>
        </div>
      </section>
      <div className="teach-side">
        {gaps.length > 0 && (
          <section className="card teach-history" aria-label="AI ยังตอบไม่ได้">
            <h3>AI ยังตอบไม่ได้ ({gaps.length})</h3>
            {gaps.map((g) => (
              <div key={g.id} className="teach-item">
                <div className="teach-item-main">
                  <b className="teach-item-text">{g.question}</b>
                  {g.staff && <div className="teach-item-text">เจ้าหน้าที่ตอบ: {g.staff}</div>}
                </div>
                <div className="teach-gap-btns">
                  <button className="btn primary small" onClick={() => teachGap(g)}>สอน</button>
                  <button className="btn ghost small" onClick={() => dismissGap(g.id)}>ไม่ต้อง</button>
                </div>
              </div>
            ))}
          </section>
        )}
        <TeachHistory refresh={historyKey} />
      </div>
    </div>
  );
}

function ProposalCard({ p, state, error, onSave, onCancel }: { p: TeachProposal; state: CardState; error?: string; onSave: (p: TeachProposal) => void; onCancel: () => void }) {
  const [edit, setEdit] = useState<TeachProposal | null>(null);
  const v = edit ?? p;
  const example = p.kind === "example";
  const open = state === "open";
  return (
    <div className={`teach-card ${state === "cancelled" ? "off" : ""}`}>
      <div className="row"><span className="chip">{p.medical ? "รอแพทย์อนุมัติ" : KIND[p.kind]}</span>{p.target && <span className="chip orange">แก้ข้อมูลเดิม</span>}</div>
      {edit && open ? (
        <>
          <label>{example ? "ลูกค้าถาม" : "หัวข้อ"}<input value={v.title} onChange={(e) => setEdit({ ...v, title: e.target.value })} /></label>
          <label>{example ? "ตอบ" : "รายละเอียด"}<textarea rows={4} value={v.content} onChange={(e) => setEdit({ ...v, content: e.target.value })} /></label>
          {p.expires_on && <label>ใช้ถึงวันที่<input type="date" min={bkkDay(Date.now())} value={v.expires_on ?? ""} onChange={(e) => setEdit({ ...v, expires_on: e.target.value || null })} /></label>}
        </>
      ) : (
        <>
          <b>{p.title}</b>
          {p.target && <div className="teach-old"><b>เดิม</b><div className="pre">{p.target.content}</div></div>}
          <div>{p.target && <b>ใหม่</b>}<div className="pre">{p.content}</div></div>
          {p.expires_on && <div>ใช้ถึง {dmy(p.expires_on)}</div>}
        </>
      )}
      {p.notes.map((n) => <div key={n} className="note">{n}</div>)}
      {error && <div className="chip red teach-error" role="alert">{error}</div>}
      {state === "saved" || state === "draft" || state === "cancelled" ? (
        <div role="status"><b>{state === "saved" ? "บันทึกแล้ว AI ใช้ได้ทันที" : state === "draft" ? "บันทึกเป็นร่างแล้ว รอแพทย์อนุมัติ" : "ยกเลิกแล้ว"}</b></div>
      ) : (
        <div className="teach-actions">
          <button className="btn primary" disabled={!open || !v.title.trim() || !v.content.trim()} onClick={() => { onSave(v); setEdit(null); }}>{state === "saving" ? "กำลังบันทึก…" : "บันทึก"}</button>
          <button className="btn ghost" disabled={!open} onClick={() => setEdit(edit ? null : p)}>{edit ? "เลิกแก้" : "แก้ไข"}</button>
          <button className="btn ghost" disabled={!open} onClick={onCancel}>ยกเลิก</button>
        </div>
      )}
    </div>
  );
}

function TeachHistory({ refresh }: { refresh: number }) {
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ items: TeachLog[]; total: number } | null>(null);
  const [msg, setMsg] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/knowledge/teach?page=${page}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setData(j);
      setMsg("");
    } catch (e) {
      setMsg(errText(e));
    }
  }, [page]);
  useEffect(() => { load(); }, [load, refresh]);

  async function revert(id: string) {
    if (confirm !== id) return setConfirm(id);
    setConfirm(null);
    setBusy(true);
    try {
      await call({ action: "revert", id });
      await load();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  }
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  return (
    <section className="card teach-history" aria-label="ประวัติการสอน">
      <h3>ประวัติการสอน</h3>
      {msg && <div className="chip red teach-error" role="alert">{msg}</div>}
      {data?.items.length === 0 && <div className="empty">ยังไม่มีประวัติ</div>}
      {data?.items.map((t) => (
        <div key={t.id} className={`teach-item ${t.reverted_at ? "off" : ""}`}>
          <div className="teach-item-main">
            <b>{t.title}</b>
            <div className="teach-item-text">{t.content}</div>
            <div className="muted small">
              {t.edited ? "แก้" : "เพิ่ม"}{KIND[t.kind]} · {t.by ?? "แอดมิน"} · {dmyTimeAt(t.created_at)}
              {t.draft && " · ร่าง"}{t.expires_at && ` · ใช้ถึง ${dmyAt(Date.parse(t.expires_at) - 1)}`}
            </div>
          </div>
          <button className="btn ghost small" disabled={busy || !!t.reverted_at} onClick={() => revert(t.id)}>{t.reverted_at ? "ย้อนแล้ว" : confirm === t.id ? "ยืนยัน" : "ย้อนกลับ"}</button>
        </div>
      ))}
      {pages > 1 && (
        <div className="row between">
          <button className="btn ghost small" disabled={page === 0} onClick={() => setPage(page - 1)}>ก่อนหน้า</button>
          <span className="small">{page + 1} / {pages}</span>
          <button className="btn ghost small" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>ถัดไป</button>
        </div>
      )}
    </section>
  );
}
