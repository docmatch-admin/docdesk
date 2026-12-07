/**
 * เรียก API ของ LINE/Meta ตอนส่งข้อความ: มีเวลารอสูงสุด และลองซ้ำเมื่อปลายทางล้มชั่วคราว
 * - ทุกคำขอหมดเวลาใน timeoutMs (ไม่ปล่อยให้ค้างจนชนเพดานของ route แล้วปุ่มส่งค้าง)
 * - ลองซ้ำเฉพาะกรณีที่ปลอดภัย ผู้เรียกบอกเองว่า status ไหนลองซ้ำได้ (LINE มี retry key กันลูกค้าได้ซ้ำ Meta ไม่มี)
 */
export const SEND_TIMEOUT_MS = 12_000;
const BACKOFF_MS = [600, 1_800];

export interface RetryPolicy {
  /** จำนวนครั้งที่ลองซ้ำ (ไม่นับครั้งแรก) */
  retries?: number;
  timeoutMs?: number;
  /** status นี้ลองซ้ำได้ไหม (ได้คำตอบกลับมาแล้ว) */
  retryStatus: (status: number, body: string) => boolean;
  /** เชื่อมต่อไม่ได้/หมดเวลา ลองซ้ำได้ไหม · timeout = รอนานเกินจนยกเลิกเอง (ปลายทางอาจได้รับไปแล้ว) */
  retryNetwork: (timeout: boolean) => boolean;
  /** ใช้ในเทส */
  sleep?: (ms: number) => Promise<void>;
}

export class SendTimeoutError extends Error {
  constructor(ms: number) { super(`ปลายทางไม่ตอบภายใน ${Math.round(ms / 1000)} วินาที`); this.name = "SendTimeoutError"; }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** body ของคำตอบที่ไม่สำเร็จถูกอ่านไว้แล้วใน text (อ่านซ้ำจาก Response ไม่ได้) */
export interface SendResult { res: Response; text: string | null; attempts: number }

export async function fetchWithRetry(url: string, init: RequestInit, policy: RetryPolicy): Promise<SendResult> {
  const retries = policy.retries ?? 2;
  const timeoutMs = policy.timeoutMs ?? SEND_TIMEOUT_MS;
  const sleep = policy.sleep ?? wait;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      if (attempt < retries && policy.retryNetwork(timeout)) { await sleep(BACKOFF_MS[attempt] ?? 2_000); continue; }
      throw timeout ? new SendTimeoutError(timeoutMs) : e;
    }
    if (res.ok) return { res, text: null, attempts: attempt + 1 };
    const text = await res.text().catch(() => "");
    if (attempt < retries && policy.retryStatus(res.status, text)) {
      const after = Number(res.headers.get("retry-after"));
      await sleep(after > 0 && after <= 5 ? after * 1000 : BACKOFF_MS[attempt] ?? 2_000);
      continue;
    }
    return { res, text, attempts: attempt + 1 };
  }
}
