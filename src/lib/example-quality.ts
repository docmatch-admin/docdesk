import { hasBookingSignal } from "./booking-rules";
import { scrubPII } from "./pii";
import { classifyClosingMessage, isAttachmentPlaceholder } from "./suggest-rules";

/**
 * คัดคำตอบของเจ้าหน้าที่ที่ใช้ซ้ำกับลูกค้าคนอื่นได้ (ไม่มี I/O ใช้ได้ทั้ง server และหน้าเว็บ)
 * คำตอบเฉพาะคนหรือเฉพาะวันทำให้ AI ตอบผิดบริบท คำตอบติดดาวผ่านเสมอ เพราะคนเลือกแล้ว
 */
interface Pair { question: string; answer: string }

const MASKED = /\[(เลขบัตร|อีเมล|เบอร์โทร|ลบแล้ว)[^\]]*\]/;
const HOLDING = /(รอ|ขอเวลา)\s*(สัก)?ครู่|แป๊บนึง|แป๊ปนึง|เดี๋ยว(ขอ)?(เช็ค|เช็ก|ตรวจสอบ|สอบถาม)/;
const TIME_BOUND = /วันนี้|พรุ่งนี้|เมื่อวาน|มะรืน|เมื่อกี้|ตอนนี้คิว|\d{1,2}\s*\/\s*\d{1,2}(\s*\/\s*\d{2,4})?|วันที่\s*\d{1,2}/;
const PERSONAL = /ผล(ตรวจ|เลือด|แล็บ|แลป)?ของ(คุณ|คนไข้|น้อง|ท่าน)|ใบเสร็จของ|นัดของ(คุณ|คนไข้|น้อง)/;
const GREETING_ONLY = /^(สวัสดี|หวัดดี|ยินดีให้บริการ|สอบถามได้เลย)[\sก-๙]{0,24}$/;
const MIN_ANSWER = 8;
const MIN_QUESTION = 4;

/** null = ใช้ซ้ำได้ ไม่งั้นคืนเหตุผลสั้นๆ */
export function notReusableReason({ question, answer }: Pair): string | null {
  const q = question.trim();
  const a = answer.trim();
  if ([...a].length < MIN_ANSWER || classifyClosingMessage(a) || GREETING_ONLY.test(a)) return "ตอบรับสั้นๆ";
  if (HOLDING.test(a) && [...a].length < 60) return "ขอให้รอ";
  if (MASKED.test(a) || PERSONAL.test(a)) return "เฉพาะลูกค้าคนนั้น";
  if (TIME_BOUND.test(a)) return "เฉพาะวันนั้น";
  if ([...q].length < MIN_QUESTION || q === "(ไม่มีคำถาม)" || q.split("\n").every((l) => !l.trim() || isAttachmentPlaceholder(l)) || classifyClosingMessage(q)) return "ไม่รู้ว่าตอบคำถามอะไร";
  return null;
}

export const isReusable = (e: Pair & { starred?: boolean }) => !!e.starred || !notReusableReason(e);

export interface Repeat { id: string; repeats: number; group_id: string }
interface Candidate extends Pair { id: string; starred: boolean; active: boolean; use_count: number; created_at: string }

const HAS_PRICE = /\d[\d,]*\s*(บาท|฿|baht)|ราคา\s*\d/i;
const HAS_NAME = /(?<!ขอบ|ขอบพระ)คุณ\s?(?!หมอ|พยาบาล|ลูกค้า|แม่|พ่อ|แพทย์|ภาพ|สมบัติ|ค่า|สามารถ|ต้อง|จะ|มี)[ก-๙]{2,}/;
const HELLO = /^(สวัสดี|หวัดดี|ดีครับ|ดีค่ะ|hello|hi)[\s!.]*(ครับ|ค่ะ|คะ|คับ|จ้า)?[\s!.]*$/i;
/** คำถามที่ติดดาวไปก็ไม่มีประโยชน์: ทักทาย มีสติกเกอร์หรือไฟล์ปน หรือเรื่องจอง ซึ่งระบบจองตอบเอง */
const poorStarQuestion = (q: string) =>
  HELLO.test(q.trim()) || q.split("\n").some(isAttachmentPlaceholder) || hasBookingSignal(q) || /วันที่ต้องการ/.test(q);
const MAX_STAR_CHARS = 200;
export const MAX_STAR_CANDIDATES = 10;

/** คำตอบที่ควรให้คนพิจารณาติดดาว: คำถามที่ถูกถามซ้ำ คำตอบสั้น ไม่มีราคา (ราคามาจากเว็บ) เรื่องละ 1 คำตอบ */
export function starCandidates<T extends Candidate>(examples: T[], repeats: Repeat[]): (T & { repeats: number })[] {
  const info = new Map(repeats.map((r) => [r.id, r]));
  const starredGroups = new Set(examples.filter((e) => e.starred).map((e) => info.get(e.id)?.group_id).filter(Boolean));
  const seen = new Set<string>();
  return examples
    .filter((e) => e.active && !e.starred && info.has(e.id) && !notReusableReason(e) && !poorStarQuestion(e.question))
    .filter((e) => [...e.answer].length <= MAX_STAR_CHARS && !HAS_PRICE.test(e.answer) && !HAS_NAME.test(e.answer) && scrubPII(e.answer) === e.answer)
    .map((e) => ({ ...e, repeats: info.get(e.id)!.repeats }))
    .sort((a, b) => b.repeats - a.repeats || b.use_count - a.use_count || b.created_at.localeCompare(a.created_at))
    .filter((e) => {
      const g = info.get(e.id)!.group_id;
      if (seen.has(g) || starredGroups.has(g)) return false;
      seen.add(g);
      return true;
    })
    .slice(0, MAX_STAR_CANDIDATES);
}
