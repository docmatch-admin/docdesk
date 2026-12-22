import { hasBookingSignal } from "./booking-rules";
import type { SuggestionOption } from "./types";
import { CUSTOMER_QUESTION } from "./suggest-rules";
import { findRedFlag, hasSymptomSignal } from "./symptom-rules";

/**
 * เมื่อไรไม่ต้องให้ AI ร่าง (ไม่มี I/O) เจ้าหน้าที่กด "แนะนำใหม่" ได้เสมอ
 * อาการและสัญญาณอันตรายไม่เข้ากฎข้ามข้อใดเลย เพราะร่างมีคำแนะนำฉุกเฉิน
 */
const GREETING = /^(สวัสดี|หวัดดี|ดี|ฮัลโหล|hello|hi|hey|สอบถามหน่อย|ขอสอบถามหน่อย|สอบถาม|ขอสอบถาม|อยู่ไหม|มีใครอยู่ไหม|แอดมิน|คลินิก|คุณหมอ|นะ|หน่อย|ได้ไหม|ค่ะ|คะ|ครับ|คับ|ค่า|จ้า)+$/i;
const POLITE_NOISE = /[\p{P}\p{S}\p{Extended_Pictographic}\u200d\ufe0f\s]/gu;
const HELLO = /สวัสดี|หวัดดี|ฮัลโหล|hello|hi|hey|สอบถาม|อยู่ไหม/i;

export const isGreetingOnly = (text: string) => {
  const t = text.replace(POLITE_NOISE, "");
  return !!t && HELLO.test(t) && GREETING.test(t);
};

/** ทักทายอย่างเดียว: ตอบด้วยข้อความตายตัว ไม่เรียก AI */
export const greetingOption = (): SuggestionOption => ({ text: "สวัสดีค่ะ สอบถามเรื่องอะไรดีคะ 😊", source: "history", ref_ids: [], confidence: 0.9 });

const STAFF_ONLY = [
  // ขอผลหรือให้แปลผล (ถามว่าผลออกกี่วัน AI ตอบได้ จึงไม่นับ)
  /(ขอ|ดู|แปล|อ่าน|ส่ง)\s*ผล(เลือด|ตรวจ|แล็บ|แลบ|แลป)/, /ผล(เลือด|ตรวจ|แล็บ|แลบ|แลป)[^\n]{0,20}(ปกติไหม|เป็นยังไง|เป็นไง|หมายความ|ออกหรือยัง|ออกยัง|ได้หรือยัง)/,
  /ร้องเรียน|ไม่พอใจ|ผิดหวัง|แย่มาก/,
  /ขอ(คุย|พูด|สาย|ปรึกษา)(กับ|สาย)?\s*(เจ้าหน้าที่|แอดมิน|พยาบาล|คุณหมอ|หมอ|คนจริง)/,
  /ยกเลิก(นัด|คิว|การจอง|จอง)/,
];
/** ถามเรื่องอื่นมาด้วย AI ยังช่วยร่างส่วนนั้นได้ */
const ALSO_ASKS = /ราคา|เท่าไ|กี่บาท|กี่โมง|มี.{0,20}(ไหม|มั้ย)/;

export const isStaffOnly = (text: string) =>
  STAFF_ONLY.some((r) => r.test(text)) && !ALSO_ASKS.test(text) && !hasSymptomSignal(text) && !findRedFlag(text);

const STAFF_CHATTING_MS = 15 * 60_000;
const SHORT_REPLY = 40;
const STALE_MS = 3 * 86_400_000;

interface Turn { direction: string; sender_type: string; created_at: string }

/** ใช้เฉพาะตอนเปิดแชท โหมดที่ AI ตอบเองไม่ใช้ เพราะลูกค้าต้องได้คำตอบ */
export function skipOnOpen(text: string, msgs: Turn[], now: number): "staff_chatting" | "stale" | null {
  if (hasSymptomSignal(text) || findRedFlag(text)) return null;
  const last = msgs.at(-1);
  if (last && now - Date.parse(last.created_at) > STALE_MS) return "stale";
  const lastOut = [...msgs].reverse().find((m) => m.direction === "out");
  const chatting = lastOut?.sender_type === "staff" && now - Date.parse(lastOut.created_at) < STAFF_CHATTING_MS;
  // ลูกค้าแค่ตอบสิ่งที่เจ้าหน้าที่เพิ่งถาม เช่น อายุ ชื่อ สิทธิ
  return chatting && [...text].length <= SHORT_REPLY && !CUSTOMER_QUESTION.test(text) && !hasBookingSignal(text) ? "staff_chatting" : null;
}
