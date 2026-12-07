/**
 * ถามซ้ำตามรอบ เฉพาะตอนเปิดหน้าจออยู่ (แท็บที่ซ่อนไว้ไม่ยิง) กลับมาที่แท็บแล้วเลยรอบ → ถามทันทีครั้งเดียว
 * คืนฟังก์ชันหยุด
 */
export function everyVisible(fn: () => void, ms: number): () => void {
  let last = Date.now();
  const run = () => { last = Date.now(); fn(); };
  const tick = () => { if (document.visibilityState === "visible") run(); };
  const onVisible = () => { if (document.visibilityState === "visible" && Date.now() - last >= ms) run(); };
  const t = setInterval(tick, ms);
  document.addEventListener("visibilitychange", onVisible);
  return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
}

/** หลายจุดในหน้าเดียวขอ URL เดียวกันพร้อมกัน (เช่น badge เมนูซ้าย + แถบล่างมือถือ) → ยิงจริงครั้งเดียว */
const shared = new Map<string, { at: number; p: Promise<unknown> }>();
export function sharedJson<T>(url: string, windowMs = 1_500): Promise<T | null> {
  const hit = shared.get(url);
  if (hit && Date.now() - hit.at < windowMs) return hit.p as Promise<T | null>;
  const p = fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);
  shared.set(url, { at: Date.now(), p });
  return p;
}
