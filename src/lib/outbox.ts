import type { FailedSend } from "./send-log";
import type { Message } from "./types";

/**
 * ข้อความที่กำลังส่งจากเครื่องนี้ (บับเบิลขึ้นทันทีที่กดส่ง) — แยกจาก state ของหน้าแชท:
 * สลับแชท โหลดแชทใหม่ หรือไปหน้าอื่นระหว่างส่ง บับเบิลและผลการส่งยังอยู่กับแชทเดิม
 * แต่ละแชทส่งทีละข้อความตามลำดับที่กด · ไม่ส่งซ้ำเองไม่ว่ากรณีใด
 */
export interface OutDraft {
  text: string;
  suggestionId: string | null;
  chosenIndex: number | null;
  skipTranslate: boolean;
  cancelBookingId: string | null;
}
export interface OutItem extends OutDraft {
  /** = messages.id ที่ server จะบันทึก */
  id: string;
  conversationId: string;
  created_at: string;
  /** unsure = เน็ตหลุด/หมดเวลา ไม่รู้ว่าลูกค้าได้รับหรือยัง */
  state: "sending" | "sent" | "unsure";
  /** ข้อความที่ส่งจริง (แปลแล้ว) */
  body: string | null;
  doneAt: number | null;
}
export type SendOutcome =
  | { kind: "sent"; item: OutItem; warning: string | null }
  | { kind: "failed"; item: OutItem; failed: FailedSend; error: string }
  | { kind: "rejected"; item: OutItem; error: string }
  | { kind: "unsure"; item: OutItem };
/** ข้อความที่ส่งไม่ได้และรอคืนลงช่องพิมพ์ของแชทเดิม */
export interface Returned { draft: OutDraft; error: string }

export const UNSURE_TEXT = "ไม่แน่ใจว่าส่งถึงหรือยัง";
/** server ตัดที่ 60 วินาที เกินนี้ถือว่าไม่รู้ผล (ไม่ปล่อยให้ข้อความถัดไปรอไม่จบ) */
const CLIENT_TIMEOUT_MS = 70_000;
/** ส่งแล้วแต่ realtime ยังไม่มา: แสดงจากเครื่องนี้ได้นานสุดเท่านี้ */
const SENT_KEEP_MS = 5 * 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

function newUuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // เบราว์เซอร์เก่า (iOS ก่อน 15.4)
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** ปลายทางไม่ตอบ หรือได้รับไปบางส่วน: คืนลงช่องพิมพ์แล้วกดใหม่จะซ้ำ */
const maybeDelivered = (error: string) => /ไม่ตอบภายใน|ลูกค้าได้รับแล้ว|timed? ?out|aborted/i.test(error);

export class Outbox {
  private list: OutItem[] = [];
  private listeners = new Set<() => void>();
  private tail = new Map<string, Promise<unknown>>();
  private returned = new Map<string, Returned[]>();
  private post: (url: string, init: RequestInit) => Promise<Response>;
  private now: () => number;
  constructor(post: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i), now: () => number = Date.now) {
    this.post = post;
    this.now = now;
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  /** อ้างอิงเดิมจนกว่าจะมีอะไรเปลี่ยน (useSyncExternalStore) */
  items = () => this.list;
  private set(next: OutItem[]) { this.list = next; for (const fn of this.listeners) fn(); }

  /** งานส่งของแชทเดียวกันทำทีละงานตามลำดับ (ข้อความ และรูป/ไฟล์) */
  inOrder<T>(conversationId: string, run: () => Promise<T>): Promise<T> {
    const p = (this.tail.get(conversationId) ?? Promise.resolve()).then(run, run);
    const quiet = p.catch(() => undefined);
    this.tail.set(conversationId, quiet);
    void quiet.then(() => { if (this.tail.get(conversationId) === quiet) this.tail.delete(conversationId); });
    return p;
  }

  /** ขึ้นบับเบิลทันที แล้วส่ง */
  send(conversationId: string, draft: OutDraft): Promise<SendOutcome> {
    const at = this.now();
    const item: OutItem = { ...draft, id: newUuid(), conversationId, created_at: new Date(at).toISOString(), state: "sending", body: null, doneAt: null };
    this.set([...this.list.filter((x) => !(x.state === "sent" && at - (x.doneAt ?? 0) > SENT_KEEP_MS)), item]);
    return this.inOrder(conversationId, () => this.deliver(item));
  }

  private async deliver(item: OutItem): Promise<SendOutcome> {
    const settle = (patch: Partial<OutItem>) => {
      const next = { ...item, ...patch, doneAt: this.now() };
      this.set(this.list.map((x) => (x.id === item.id ? next : x)));
      return next;
    };
    const remove = () => this.set(this.list.filter((x) => x.id !== item.id));
    const unsure = (): SendOutcome => ({ kind: "unsure", item: settle({ state: "unsure" }) });

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS);
    let res: Response;
    let j: { error?: string; code?: string; failed?: FailedSend | null; body?: string; warning?: string } | null;
    try {
      res = await this.post(`/api/conversations/${item.conversationId}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          messageId: item.id, text: item.text, suggestionId: item.suggestionId, chosenIndex: item.chosenIndex,
          skipTranslate: item.skipTranslate, cancelBookingId: item.cancelBookingId,
        }),
      });
      j = await res.json().catch(() => null);
    } catch {
      return unsure();
    } finally {
      clearTimeout(timer);
    }
    // duplicate = คำขอเดิมถูกส่งซ้ำโดยเบราว์เซอร์ ข้อความนี้บันทึกไว้แล้ว
    if (res.ok || j?.code === "duplicate") return { kind: "sent", item: settle({ state: "sent", body: j?.body ?? null }), warning: j?.warning ?? null };
    if (j?.failed) { remove(); return { kind: "failed", item, failed: j.failed, error: j.error ?? "ส่งไม่สำเร็จ" }; }
    // ไม่ใช่คำตอบจาก API ของเรา (เช่น function ถูกตัดกลางทาง) = ไม่รู้ผล
    if (!j?.error || maybeDelivered(j.error)) return unsure();
    remove();
    this.returned.set(item.conversationId, [...(this.returned.get(item.conversationId) ?? []), { draft: { text: item.text, suggestionId: item.suggestionId, chosenIndex: item.chosenIndex, skipTranslate: item.skipTranslate, cancelBookingId: item.cancelBookingId }, error: j.error }]);
    return { kind: "rejected", item, error: j.error };
  }

  /** ข้อความที่ส่งไม่ได้ของแชทนี้ (หยิบได้ครั้งเดียว) */
  takeReturned(conversationId: string): Returned[] {
    const r = this.returned.get(conversationId) ?? [];
    this.returned.delete(conversationId);
    return r;
  }
}

/** แยกตามผู้ใช้: ออกจากระบบแล้วคนอื่นเข้าในแท็บเดิม ไม่เห็นข้อความของคนก่อน */
let current: { userId: string; box: Outbox } | null = null;
export function outboxOf(userId: string): Outbox {
  if (current?.userId !== userId) current = { userId, box: new Outbox() };
  return current.box;
}

/** บับเบิลที่ยังไม่มีใน messages (id เดียวกันเข้ามาแล้ว = ใช้ของจริงแทน ไม่ขึ้นซ้ำ) */
export function pendingOf(items: OutItem[], conversationId: string | null, messages: Pick<Message, "id">[], now = Date.now()) {
  const have = new Set(messages.map((m) => m.id));
  const mine = items.filter((x) => x.conversationId === conversationId && !have.has(x.id) && !(x.state === "sent" && now - (x.doneAt ?? now) > SENT_KEEP_MS));
  // ไม่แน่ใจ: อยู่ตรงเวลาที่กดส่ง · กำลังส่ง/เพิ่งส่ง: ท้ายสุด
  return { tail: mine.filter((x) => x.state !== "unsure"), unsure: mine.filter((x) => x.state === "unsure") };
}

/** ผลโหลดแชท + ป้ายแดงที่เพิ่งเกิดระหว่างโหลด */
export function mergeFailed(loaded: FailedSend[], live: FailedSend[]): FailedSend[] {
  const ids = new Set(loaded.map((f) => f.id));
  return [...loaded, ...live.filter((f) => !ids.has(f.id))];
}
