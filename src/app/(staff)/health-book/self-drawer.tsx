"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { AvatarImg } from "../avatar-img";
import { levelArrow, levelTone, shortHn, splitLevelLabel, type AnyLevel } from "@/lib/health-book-rules";
import { thDateShort, whenShort } from "@/lib/health-book-staff-rules";
import type { SelfPersonDetail } from "@/lib/health-book-staff";

export const RELATION_OF: Record<string, string> = { self: "เจ้าของบัญชี", child: "ลูก", parent: "พ่อแม่", spouse: "คู่สมรส", other: "ครอบครัว" };
const chip = (level: string) => levelTone(level as AnyLevel);

/** แผงรายละเอียดของคนที่บันทึกเอง (ไม่มี HN): ตัวตน LINE · ทุกคนในบัญชี · ยา ค่าล่าสุด วัคซีน · เปิดแชทเพื่อผูก HN */
export function SelfDrawer({ id, canChat, onClose }: { id: string; canChat: boolean; onClose: () => void }) {
  const [d, setD] = useState<SelfPersonDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setD(null); setErr(null);
    fetch(`/api/health-book/staff/person/${encodeURIComponent(id)}`).then(async (r) => {
      const j = await r.json().catch(() => null);
      if (!alive) return;
      if (r.ok && j) setD(j); else setErr(j?.error ?? "โหลดไม่สำเร็จ");
    }).catch(() => alive && setErr("โหลดไม่สำเร็จ"));
    return () => { alive = false; };
  }, [id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="drawer-overlay" onClick={onClose}>
      <aside className="drawer hb-drawer" role="dialog" aria-modal="true" aria-label="ข้อมูลสมุดที่บันทึกเอง" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>สมุดที่บันทึกเอง</h2>
          <button type="button" className="icon-btn" aria-label="ปิด" onClick={onClose}><Icon name="x" /></button>
        </header>
        <div className="drawer-body">
          {!d ? <p className={err ? "error" : "muted"}>{err ?? "กำลังโหลด…"}</p> : (
            <>
              <div className="hb-line">
                <AvatarImg url={d.line.avatar} name={d.line.name ?? d.name} className="hb-line-av" size={48} />
                <div>
                  <div className="drawer-name">{d.line.name ?? "ไม่ทราบชื่อ LINE"}</div>
                  <div className="muted small">{d.line.conversationId ? "เคยทักแชท OA" : "ยังไม่เคยทักแชท OA"}</div>
                </div>
              </div>
              <dl className="hb-kv hb-kv-wide">
                <dt>สมุดของ</dt><dd>{RELATION_OF[d.relation] ?? "ครอบครัว"}: <b>{d.name}</b></dd>
                <dt>เริ่มใช้</dt><dd>{thDateShort(d.createdAt.slice(0, 10), d.today)}</dd>
                <dt>ใช้ล่าสุด</dt><dd>{d.lastUsed ? whenShort(d.lastUsed, d.today) : <span className="muted">–</span>}</dd>
                <dt>HN</dt><dd>{d.hns.length ? d.hns.map((h) => <Link key={h.hn} href={`/health-book/${shortHn(h.hn)}`} className="hb-hn-link">{h.name} · HN {shortHn(h.hn)}{h.role === "relative" ? " (ญาติ)" : ""}</Link>) : <span className="muted">ยังไม่ได้ผูก</span>}</dd>
              </dl>
              {d.relation === "self" && !d.hns.some((h) => h.role === "patient") && (
                <p className="hb-note" style={{ margin: 0 }}>{d.line.conversationId
                  ? "ผูก HN ให้บัญชีนี้ในแชท แล้วข้อมูลที่บันทึกเองจะย้ายไปอยู่กับ HN อัตโนมัติ"
                  : "ผูก HN ได้เมื่อคนไข้ทักแชท OA ก่อน (หรือสแกนรหัสผูกบัญชีที่คลินิก)"}</p>
              )}
              {canChat && d.line.conversationId && <Link className="btn ghost" href={`/inbox?c=${d.line.conversationId}`}><Icon name="chat" size={16} />เปิดแชท</Link>}

              {d.people.length > 1 && (
                <section className="hb-dsec">
                  <h3>คนในบัญชีนี้ที่บันทึกเอง</h3>
                  <ul className="hb-meds">{d.people.map((p) => <li key={p.id}><span className="one"><b>{p.name}</b> <span className="muted">{RELATION_OF[p.relation] ?? "ครอบครัว"}{p.id === d.id ? " · กำลังดู" : ""}</span></span></li>)}</ul>
                </section>
              )}
              <section className="hb-dsec">
                <h3>ค่าล่าสุด</h3>
                {!d.bp && !d.sugar ? <div className="muted small">ยังไม่มีค่าที่บันทึก</div> : (
                  <dl className="hb-kv">
                    {d.bp && <><dt>ความดัน</dt><dd><b>{d.bp.sys}/{d.bp.dia}</b> <span className={`lab-chip ${chip(d.bp.level)}`}>{levelArrow(d.bp.level) ? `${levelArrow(d.bp.level)} ` : ""}{splitLevelLabel(d.bp.label)[0]}</span>{splitLevelLabel(d.bp.label)[1] ? <span className="lv-advice">{splitLevelLabel(d.bp.label)[1]}</span> : null} <span className="muted">{whenShort(d.bp.at, d.today)}</span></dd></>}
                    {d.sugar && <><dt>น้ำตาล</dt><dd><b>{d.sugar.glucose}</b> <span className={`lab-chip ${chip(d.sugar.level)}`}>{levelArrow(d.sugar.level) ? `${levelArrow(d.sugar.level)} ` : ""}{splitLevelLabel(d.sugar.label)[0]}</span>{splitLevelLabel(d.sugar.label)[1] ? <span className="lv-advice">{splitLevelLabel(d.sugar.label)[1]}</span> : null} <span className="muted">{whenShort(d.sugar.at, d.today)}</span></dd></>}
                  </dl>
                )}
              </section>
              <section className="hb-dsec">
                <h3>ยาที่บันทึก {d.meds.length ? `${d.meds.length} รายการ` : ""}</h3>
                {!d.meds.length ? <div className="muted small">ยังไม่มียา</div> : (
                  <ul className="hb-meds">{d.meds.map((m) => <li key={m.id}><b className="one">{m.name}</b><span className="muted one">{[m.usage, m.note].filter(Boolean).join(" · ")}</span></li>)}</ul>
                )}
              </section>
              <section className="hb-dsec">
                <h3>วัคซีน</h3>
                {!d.vaccines.length ? <div className="muted small">ยังไม่มีวัคซีน</div> : (
                  <ul className="hb-meds">{d.vaccines.map((v) => <li key={v.id}><b className="one">{v.name} <span className="muted" style={{ fontWeight: 400 }}>เข็ม {v.doseNo}</span></b><span className="muted one">{thDateShort(v.givenOn, d.today)}{v.nextDue ? ` · เข็มถัดไป ${thDateShort(v.nextDue, d.today)}` : ""}</span></li>)}</ul>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
