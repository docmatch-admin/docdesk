"use client";

import { useState } from "react";
import type { ReviewResult } from "@/lib/reply-review";

type Vote = "after" | "same" | "before";
interface Item { id: string; result?: ReviewResult; error?: string; vote?: Vote }
const VOTES: { key: Vote; label: string }[] = [
  { key: "before", label: "แบบเดิมดีกว่า" },
  { key: "same", label: "พอกัน" },
  { key: "after", label: "แบบใหม่ดีกว่า" },
];

/** ทดสอบคำตอบ AI กับคำถามจริง ไม่ส่งถึงลูกค้า ผลโหวตอยู่เฉพาะหน้านี้ */
export function ReplyReview() {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const patch = (id: string, p: Partial<Item>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...p } : i)));

  async function run() {
    setBusy(true);
    setMsg("");
    setItems([]);
    try {
      const r = await fetch("/api/ai-check/replies");
      const { ids = [], error } = (await r.json()) as { ids?: string[]; error?: string };
      if (!r.ok) return setMsg(error ?? "ทดสอบไม่สำเร็จ");
      if (!ids.length) return setMsg("ยังไม่มีแชทที่ใช้ทดสอบได้");
      setItems(ids.map((id) => ({ id })));
      for (const id of ids) {
        const res = await fetch("/api/ai-check/replies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
        const j = await res.json().catch(() => ({}));
        patch(id, res.ok ? { result: j as ReviewResult } : { error: j.error ?? "ทดสอบไม่สำเร็จ" });
      }
    } catch {
      setMsg("ทดสอบไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  const done = items.filter((i) => i.result || i.error).length;
  const count = (v: Vote) => items.filter((i) => i.vote === v).length;
  return (
    <div className="review">
      <div className="card review-head">
        <button className="btn primary" disabled={busy} onClick={run}>{busy ? `กำลังทดสอบ ${done}/${items.length || "…"}` : "ทดสอบกับ 10 แชทล่าสุด"}</button>
        <div role="status">{msg || (items.some((i) => i.vote) ? `ใหม่ดีกว่า ${count("after")} · พอกัน ${count("same")} · เดิมดีกว่า ${count("before")}` : "ใช้คำถามจริง ไม่ส่งถึงลูกค้า")}</div>
      </div>
      {items.map((i, n) => (
        <article key={i.id} className="card review-item">
          <div><b>{n + 1}. ลูกค้าถาม</b><div className="pre">{i.result?.question ?? i.error ?? "กำลังร่างคำตอบ…"}</div></div>
          {i.result && (
            <>
              <div className="review-cols">
                <div><b>แบบเดิม</b><div className="pre">{i.result.before || "-"}</div></div>
                <div><b>แบบใหม่</b><div className="pre">{i.result.after || "-"}</div>
                  {i.result.needsHuman && <span className="chip orange">ให้คนตอบ</span>}
                  {i.result.note && <div className="note">{i.result.note}</div>}
                </div>
                <div><b>เจ้าหน้าที่ตอบจริง</b><div className="pre">{i.result.staff ?? "-"}</div></div>
              </div>
              <div className="review-votes" role="group" aria-label={`ผลข้อ ${n + 1}`}>
                {VOTES.map((v) => (
                  <button key={v.key} className={`btn small ${i.vote === v.key ? "primary" : "ghost"}`} aria-pressed={i.vote === v.key} onClick={() => patch(i.id, { vote: v.key })}>{v.label}</button>
                ))}
              </div>
            </>
          )}
        </article>
      ))}
    </div>
  );
}
