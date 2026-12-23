import { bkkDay, dmy } from "./date-format";
import { scrubPII } from "./pii";
import { findRedFlag, hasSymptomSignal, SYMPTOM_GUIDE_CATEGORY } from "./symptom-rules";

/** กติกาการสอน AI (ไม่มี I/O) ตรวจซ้ำทุกครั้งตอนบันทึก ไม่เชื่อข้อเสนอที่ส่งกลับมาจากหน้าเว็บ */
export type TeachKind = "fact" | "style" | "example";
export const STYLE_CATEGORY = "นโยบายการตอบ";
export const DEFAULT_CATEGORY = "ข้อมูลคลินิก";
export const MAX_TEACH_CHARS = 1500;
export const MAX_PROPOSALS = 3;
const MAX_TITLE = 80;
const MAX_EXPIRY_DAYS = 730;

export interface TeachProposal {
  kind: TeachKind;
  category: string;
  /** example: คำถามของลูกค้า */
  title: string;
  /** example: คำตอบที่ถูก */
  content: string;
  /** YYYY-MM-DD ใช้ถึงสิ้นวันนั้น */
  expires_on: string | null;
  /** เรื่องอาการหรือยา: เก็บเป็นร่างจนแพทย์อนุมัติ */
  medical: boolean;
  /** แก้ข้อมูลเดิม */
  target: { id: string; title: string; content: string; updated_at: string } | null;
  notes: string[];
}

export const TEACH_ERRORS = {
  price: "ราคาบริการให้แก้ที่หลังบ้านเว็บคลินิก แล้ว DocDesk จะดึงมาเอง ส่วนราคาแล็บแก้ที่แท็บราคาแล็บ ราคาจะได้ไม่ขัดกันสองที่",
  empty: "ยังไม่มีเนื้อหาให้บันทึก",
  long: `ยาวเกิน ${MAX_TEACH_CHARS} ตัวอักษร แบ่งสอนทีละเรื่อง`,
  expired: "วันหมดอายุต้องเป็นวันนี้หรือหลังจากนี้ ไม่เกิน 2 ปี",
} as const;

const PRICE = /\d[\d,.]*\s*(?:บาท|฿|baht|thb)|฿\s*\d[\d,.]*|ราคา(?:ใหม่|คือ|เป็น|เริ่มต้น|เข็มละ|ครั้งละ|\s)*\d[\d,.]*/gi;
const amounts = (t: string) => (t.match(PRICE) ?? []).map((m) => m.replace(/[^\d]/g, ""));
/** ราคาที่อยู่ในข้อมูลเดิมแล้วไม่นับ แก้เงื่อนไขอื่นของรายการนั้นได้ */
export const hasPrice = (t: string, existing = "") => {
  const old = new Set(amounts(existing));
  return amounts(t).some((a) => !old.has(a));
};

const DOSE = /\d[\d.,]*\s*(มก\.?|มิลลิกรัม|mg|มล\.?|ml|ซีซี|cc|เม็ด|ช้อน|แคปซูล)/i;
const MEDICINE = /(กิน|ทาน|ใช้|จ่าย|หยุด|แนะนำ)\s*ยา|ยา(แก้|ลด|ฆ่าเชื้อ|ปฏิชีวนะ|พารา)|พาราเซตามอล|paracetamol|ibuprofen|ไอบูโพรเฟน|antibiotic/i;
/** คำที่มีคำอาการซ้อนอยู่แต่เป็นข้อมูลทั่วไป เช่น จอดรถได้ 5 คัน ผู้ป่วยใหม่ เอชไอวี */
const NOT_MEDICAL = /(\d+|กี่|ทุก|หลาย)\s*คัน|คันละ|ผู้ป่วย|ลาป่วย|เอชไอวี|ไข้(หวัดใหญ่|เลือดออก|สมองอักเสบ|เหลือง)|ไอที/g;
export const isMedical = (t: string) => {
  const s = t.replace(NOT_MEDICAL, " ");
  return DOSE.test(s) || MEDICINE.test(s) || hasSymptomSignal(s) || !!findRedFlag(s);
};

/** สิ้นวันตามเวลาไทย */
export const expiryIso = (day: string) => new Date(Date.parse(`${day}T00:00:00+07:00`) + 86_400_000).toISOString();

export function validExpiry(day: string, now: number): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const t = Date.parse(`${day}T00:00:00+07:00`);
  return Number.isFinite(t) && bkkDay(t) === day && day >= bkkDay(now) && t < now + MAX_EXPIRY_DAYS * 86_400_000;
}

export const isClosure = (t: string) => /(คลินิก|ร้าน|เรา)?\s*(หยุด|ปิด)(ทำการ|ให้บริการ|คลินิก|ยาว|วัน|ปีใหม่|สงกรานต์|\s|$|\d)/.test(t);

export type Checked = { ok: true; proposal: TeachProposal } | { ok: false; error: string };

/** ทำความสะอาดและบังคับกติกา ใช้ทั้งตอนเสนอและตอนบันทึก */
export function checkProposal(raw: Partial<TeachProposal>, now: number): Checked {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const rawTitle = str(raw.title), rawContent = str(raw.content);
  if (!rawTitle || !rawContent) return { ok: false, error: TEACH_ERRORS.empty };
  if (rawContent.length > MAX_TEACH_CHARS || rawTitle.length > MAX_TEACH_CHARS) return { ok: false, error: TEACH_ERRORS.long };
  if (hasPrice(rawTitle) || hasPrice(rawContent, raw.target?.content)) return { ok: false, error: TEACH_ERRORS.price };

  const title = scrubPII(rawTitle), content = scrubPII(rawContent);
  let kind: TeachKind = raw.kind === "style" || raw.kind === "example" ? raw.kind : "fact";
  const medical = raw.medical === true || isMedical(`${title}\n${content}`) || str(raw.category) === SYMPTOM_GUIDE_CATEGORY;
  const notes: string[] = [];
  let target = raw.target ?? null;
  let expires = str(raw.expires_on) || null;

  if (medical) {
    // แนวทางที่อนุมัติแล้วต้องใช้ต่อได้ระหว่างรอแพทย์ จึงเพิ่มร่างใหม่ ไม่แก้ของเดิม
    const wasExample = kind === "example";
    kind = "fact"; target = null; expires = null;
    notes.push("เรื่องอาการหรือยา: บันทึกเป็นร่าง AI จะใช้หลังแพทย์อนุมัติ");
    if (wasExample) return { ok: true, proposal: { kind, category: SYMPTOM_GUIDE_CATEGORY, title: title.slice(0, MAX_TITLE), content: `ลูกค้าถาม: ${title}\nแนวทางตอบ: ${content}`, expires_on: null, medical, target, notes: withPiiNote(notes) } };
  }
  if (kind === "example") { expires = null; target = null; }
  if (expires) {
    if (!validExpiry(expires, now)) return { ok: false, error: TEACH_ERRORS.expired };
    // ถ้าทับของเดิม พอหมดอายุข้อมูลเดิมจะหายไปด้วย
    target = null;
  }
  if (expires && kind === "fact" && isClosure(`${title} ${content}`)) notes.push("ถ้าต้องปิดรับนัดด้วย เพิ่มที่ ตั้งค่า → นัดหมาย → วันหยุดพิเศษ");

  const category = medical ? SYMPTOM_GUIDE_CATEGORY : kind === "style" ? STYLE_CATEGORY : kind === "example" ? "" : (target ? str(raw.category) : str(raw.category).slice(0, 40)) || DEFAULT_CATEGORY;
  return { ok: true, proposal: { kind, category, title: kind === "example" ? title : title.slice(0, MAX_TITLE), content, expires_on: expires, medical, target, notes: withPiiNote(notes) } };

  function withPiiNote(list: string[]) {
    return title !== rawTitle || content !== rawContent ? [...list, "ตัดข้อมูลส่วนตัวออกแล้ว"] : list;
  }
}

export const teachSystem = (now: number, categories: string[]) => `คุณช่วยแอดมินคลินิกอัปเดตความรู้ให้ AI ที่ตอบแชทลูกค้า แปลงสิ่งที่แอดมินพิมพ์เป็นรายการให้ยืนยัน
วันนี้ ${bkkDay(now)} (${dmy(bkkDay(now))}) ปีที่แอดมินพิมพ์เป็น พ.ศ. ถ้าไม่ระบุปีให้ใช้ครั้งถัดไปนับจากวันนี้

kind:
- "fact" ข้อมูลคลินิก บริการ เงื่อนไข เวลา category เลือกจาก: ${categories.join(", ")} (เรื่องทั่วไปของคลินิก วันหยุด ที่จอดรถ ใช้ "${DEFAULT_CATEGORY}")
- "style" วิธีตอบหรือกติกาการตอบ ใช้กับทุกแชท
- "example" แก้คำตอบที่ผิด หรือกำหนดคำตอบของคำถามหนึ่ง title = คำถามแบบที่ลูกค้าถาม content = คำตอบที่ถูกทั้งประโยค ถ้าแอดมินบอกว่า "เมื่อกี้ตอบผิด" ให้ดูคำถามจากบทสนทนา

กฎ:
- เขียนเฉพาะสิ่งที่แอดมินบอก ห้ามเติมข้อมูลเอง ไม่ชัดหรือขาดสาระสำคัญให้ถามกลับ 1 คำถามใน reply และ items เป็น []
- content เขียนให้อ่านเข้าใจได้เองโดยไม่ต้องเห็นแชทนี้ วันที่เขียนแบบ 31/12/69 ห้ามใช้คำว่าวันนี้หรือพรุ่งนี้
- เรื่องชั่วคราว เช่น วันหยุด โปรโมชัน ของหมดชั่วคราว: ใส่ expires_on เป็นวันสุดท้ายที่ข้อมูลใช้ได้ (YYYY-MM-DD ค.ศ.) และสร้างรายการใหม่ ห้ามแก้ของเดิม เรื่องถาวรเป็น null
- ถ้าเปลี่ยนหรือขัดกับ "ข้อมูลเดิม" ให้ใส่ target_id ของรายการนั้น และเขียน content ฉบับเต็มที่แก้แล้ว คงส่วนที่ไม่เกี่ยวไว้ครบ
- medical = true ถ้าเกี่ยวกับอาการ การดูแลตัวเอง ยา หรือขนาดยา
- ชื่อหรือข้อมูลของคนไข้รายใดรายหนึ่ง ห้ามใส่ลงในรายการ
- เรื่องละ 1 รายการ ไม่เกิน ${MAX_PROPOSALS} รายการ
- ถ้าแอดมินแค่ทักหรือถาม ให้ตอบสั้นๆ ใน reply และ items เป็น []

ตอบเป็น JSON: {"reply": "ข้อความสั้นๆ ถึงแอดมิน", "items": [{"kind": "fact", "category": "", "title": "", "content": "", "expires_on": null, "medical": false, "target_id": null}]}`;
