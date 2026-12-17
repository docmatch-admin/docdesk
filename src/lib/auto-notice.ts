// ข้อความแจ้งอัตโนมัติถึงลูกค้า ส่งครั้งเดียวต่อแชท: (1) ลูกค้าต่างชาติ พิมพ์ภาษาตัวเองได้ (2) แชทลับ แจ้งว่าใครเปิดดูได้
export type NoticeKind = "language" | "sensitive";
export interface AutoNoticeSettings { language: boolean; sensitive: boolean }

export const AUTO_NOTICE_SETTING_KEY = "auto_notices";
export const DEFAULT_AUTO_NOTICES: AutoNoticeSettings = { language: true, sensitive: true };
export const normalizeAutoNotices = (v: unknown): AutoNoticeSettings => {
  const o = (v ?? {}) as Partial<AutoNoticeSettings>;
  return { language: o.language !== false, sensitive: o.sensitive !== false };
};

/** ชื่อผู้ส่งของข้อความระบบ ใช้ดูด้วยว่าแชทนี้เคยส่งแจ้งชนิดไหนแล้ว */
const SENDER = "ข้อความอัตโนมัติ";
const TAGS: Record<NoticeKind, string> = { language: "ภาษา", sensitive: "แชทลับ" };
export const noticeSender = (kinds: NoticeKind[]) => [SENDER, ...kinds.map((k) => TAGS[k])].join(" · ");
export const sentKinds = (senders: (string | null | undefined)[]): Set<NoticeKind> =>
  new Set((Object.keys(TAGS) as NoticeKind[]).filter((k) => senders.some((s) => s?.startsWith(SENDER) && s.split(" · ").includes(TAGS[k]))));

/** ข้อความต่างชาติที่ยาวพอจะเชื่อการตรวจภาษา (กัน "OK" "thx" ของคนไทย) */
export function foreignEnough(text: string, language: string): boolean {
  if (!language || language === "th") return false;
  const letters = (text.match(/\p{L}/gu) ?? []).filter((c) => !/[ก-๛]/.test(c));
  const cjk = letters.filter((c) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(c)).length;
  return cjk >= 2 || letters.length >= 8;
}

/** ข้อความที่ใช้ตัดสินภาษาของลูกค้าได้: ต่างชาติยาวพอ หรือไทยอย่างน้อย 3 ตัวอักษรไทย */
export function decidesLanguage(text: string, language: string): boolean {
  if (language === "th") return (text.match(/[\u0E01-\u0E2E]/g) ?? []).length >= 3;
  return foreignEnough(text, language);
}

/** ภาษาของลูกค้ายึดภาษาแรกที่พิมพ์มา: ล็อกแล้วไม่เปลี่ยน · ยังไม่ล็อกและข้อความตัดสินได้ = ยึดภาษานี้ */
export function contactLanguageAfter(current: { language: string | null; locked: boolean }, text: string, detected: string, opts: { webForm?: boolean } = {}) {
  if (current.locked) return { language: current.language || "th", lock: false };
  // ฟอร์มจองจากเว็บ: ภาษาตามหน้าเว็บ ไม่ใช่ภาษาที่ลูกค้าพิมพ์ → คงภาษาเดิม (ยังไม่มี = ไทย) รอข้อความที่ลูกค้าพิมพ์เองค่อยตัดสิน
  if (opts.webForm) return { language: current.language || "th", lock: false };
  if (decidesLanguage(text, detected)) return { language: detected, lock: true };
  // ข้อความสั้นหรือไม่มีตัวอักษร ("??", "OK", อีโมจิ) ตรวจภาษาไม่ได้ → คงภาษาเดิม ไม่ให้แชทต่างชาติกลายเป็นไทย
  return { language: current.language || detected, lock: false };
}

export const NOTICE_TH: Record<NoticeKind, string> = {
  language: "ท่านสามารถพิมพ์ข้อความเป็นภาษาของท่านได้ ระบบปัญญาประดิษฐ์ (AI) จะแปลให้โดยอัตโนมัติ",
  sensitive: "การสนทนานี้เป็นความลับ จะมีเพียงแพทย์ พยาบาล และเฉพาะเจ้าหน้าที่ที่ได้รับอนุญาตเท่านั้นที่เปิดดูแชทได้ค่ะ",
};

/** ฉบับที่ตรวจไว้แล้ว ภาษาอื่นให้ AI แปลจากไทย (ล้ม = อังกฤษ) */
export const NOTICE_FIXED: Record<string, Record<NoticeKind, string>> = {
  th: NOTICE_TH,
  en: {
    language: "You may write to us in your own language. Our AI system will translate your messages automatically.",
    sensitive: "This conversation is confidential. It can only be viewed by doctors, nurses and authorized staff.",
  },
  zh: {
    language: "您可以使用您的母语留言，我们的AI系统将自动为您翻译。",
    sensitive: "本次对话内容保密，仅限医生、护士及经授权的工作人员查看。",
  },
};
