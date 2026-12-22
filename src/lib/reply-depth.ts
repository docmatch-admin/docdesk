import { CUSTOMER_QUESTION, MAX_ANSWER_CHARS } from "./suggest-rules";

/** คำถามง่ายตอบสั้นและคิดน้อย (เร็ว) คำถามหลายเรื่องหรือมีรูปตอบครบทุกข้อและคิดมากขึ้น */
export type ReplyDepth = "short" | "detailed";

const LONG_QUESTION = 140;
const COMPARE = /ต่างกัน|แตกต่าง|เปรียบเทียบ|อันไหนดี|แบบไหนดี|ควรเลือก|ขั้นตอน|เตรียมตัว|มีอะไรบ้าง|รวมอะไร/;

export function replyDepth(question: string, hasImage: boolean): ReplyDepth {
  if (hasImage || COMPARE.test(question) || [...question].length > LONG_QUESTION) return "detailed";
  const asks = question.split(/\n|(?<=[?？])|(?:ค่ะ|คะ|ครับ)\s+/).filter((l) => CUSTOMER_QUESTION.test(l)).length;
  return asks >= 2 ? "detailed" : "short";
}

export const MAX_DETAILED_CHARS = 450;
export const maxAnswerChars = (d: ReplyDepth) => (d === "detailed" ? MAX_DETAILED_CHARS : MAX_ANSWER_CHARS);

export function lengthRule(d: ReplyDepth): string {
  return d === "detailed"
    ? "- ทุกตัวเลือกต้องเป็นภาษาแชท ตอบให้ครบทุกเรื่องที่ลูกค้าถาม เรื่องละ 1 บรรทัดสั้นๆ รวมไม่เกิน 6 บรรทัด ห้ามใช้ bullet หัวข้อ หรือตัวหนา ห้ามทวนคำถาม ห้ามขึ้นต้นด้วยการขอบคุณที่สอบถาม ถามกลับได้ครั้งละ 1 คำถาม เรื่องไหนไม่มีข้อมูลให้บอกว่าเจ้าหน้าที่จะตรวจสอบให้ ห้ามข้ามเงียบๆ"
    : "- ทุกตัวเลือกต้องเป็นภาษาแชท 1–2 ประโยค ยาวสุด 3 บรรทัด ห้ามใช้ bullet หัวข้อ หรือตัวหนา ห้ามทวนคำถาม ห้ามขึ้นต้นด้วยการขอบคุณที่สอบถาม ถามกลับได้ครั้งละ 1 คำถาม";
}
