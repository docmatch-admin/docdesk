// ผล EKG: กติกาและข้อความ (ไม่แตะฐานข้อมูล ใช้ได้ทั้ง server และหน้าเว็บ)
import { dmy } from "./date-format";

export type EkgReading = "pending" | "normal" | "see_doctor";
export const EKG_READINGS: { key: EkgReading; label: string }[] = [
  { key: "pending", label: "รอแพทย์อ่าน" }, { key: "normal", label: "ปกติ" }, { key: "see_doctor", label: "ควรพบแพทย์" },
];
export const ekgReadingLabel = (r: EkgReading) => EKG_READINGS.find((x) => x.key === r)!.label;
export const ekgReadingClass = (r: EkgReading) => (r === "normal" ? "ok" : r === "see_doctor" ? "bad" : "wait");
export const EKG_MAX_IMAGES = 10;
export const EKG_NOTE_MAX = 500;
export const EKG_PAGE_SIZE = 12;

export interface EkgRow {
  id: string; hn: string; name: string | null; examDate: string; pages: number | null; reading: EkgReading; note: string | null;
  sentAt: string | null; sendError: string | null; viewedAt: string | null; createdAt: string;
}
/** สถานะการส่งในหน้าเจ้าหน้าที่ */
export function ekgSendState(r: Pick<EkgRow, "reading" | "sentAt" | "viewedAt" | "sendError">): { label: string; cls: string } {
  if (r.sentAt) return r.viewedAt ? { label: "คนไข้เปิดแล้ว", cls: "ok" } : { label: "ส่งแล้ว ยังไม่เปิด", cls: "ok" };
  if (r.sendError) return { label: "ส่งไม่สำเร็จ", cls: "bad" };
  return r.reading === "pending" ? { label: "ยังส่งไม่ได้", cls: "" } : { label: "ยังไม่ส่ง", cls: "wait" };
}

const CE = (d: string) => { const [y, m, day] = d.split("-"); return `${day}/${m}/${y}`; };

/** การ์ด LINE: คนไข้ทุกภาษาที่ไม่ใช่ไทยได้อังกฤษ (เหมือนสมุดสุขภาพ) · ข้อความบนจอล็อกไม่บอกผล */
export function ekgFlex(n: { lang: "th" | "en"; reading: EkgReading; examDate: string; patientName: string | null; showName: boolean; clinic: string; viewUrl: string }) {
  const en = n.lang === "en", bad = n.reading === "see_doctor";
  const head = en ? "Your ECG result is ready" : "ผลตรวจคลื่นไฟฟ้าหัวใจ (EKG) ออกแล้ว";
  const text = (t: string, extra: Record<string, unknown> = {}) => ({ type: "text", text: t, wrap: true, size: "sm", ...extra });
  return {
    type: "flex", altText: head,
    contents: {
      type: "bubble", size: "kilo",
      body: {
        type: "box", layout: "vertical", spacing: "sm", contents: [
          text(head, { weight: "bold", size: "md", color: "#0f7a5f" }),
          ...(n.showName && n.patientName ? [text(n.patientName, { weight: "bold" })] : []),
          text(en ? `Test date ${CE(n.examDate)}` : `วันที่ตรวจ ${dmy(n.examDate)}`, { color: "#6b7280" }),
          text(bad ? (en ? "The doctor recommends that you come in to discuss this result." : "แพทย์แนะนำให้มาพบแพทย์เพื่อฟังผล") : (en ? "Doctor's reading: Normal" : "แพทย์อ่านผล: ปกติ"), { weight: "bold", color: bad ? "#b91c1c" : "#0f7a5f" }),
          text(en ? "Only this LINE account can open the result." : "เปิดดูได้เฉพาะบัญชี LINE นี้", { size: "xs", color: "#6b7280" }),
          text(n.clinic, { size: "xxs", color: "#8a8f9c", margin: "md" }),
        ],
      },
      footer: { type: "box", layout: "vertical", contents: [{ type: "button", style: "primary", color: "#0f7a5f", height: "sm", action: { type: "uri", label: en ? "View result" : "ดูผล", uri: n.viewUrl } }] },
    },
  };
}
/** บันทึกในแชทให้เจ้าหน้าที่เห็น */
export const ekgTimeline = (r: Pick<EkgRow, "examDate" | "reading" | "name">) => `ส่งผล EKG ให้คนไข้แล้ว · ${r.name ?? "-"} · ตรวจ ${dmy(r.examDate)} · ${ekgReadingLabel(r.reading)}`;

/** รวมรูป JPEG เป็น PDF ไฟล์เดียว หน้าละรูป (กว้างเท่า A4 ตามแนวของรูป) */
export function jpegsToPdf(imgs: { data: Buffer; width: number; height: number; gray: boolean }[]): Buffer {
  const parts: Buffer[] = [], offs: number[] = [];
  let len = 0;
  const put = (b: Buffer | string) => { const x = typeof b === "string" ? Buffer.from(b, "latin1") : b; parts.push(x); len += x.length; };
  const obj = (n: number, body: () => void) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put("\nendobj\n"); };
  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1, () => put("<</Type/Catalog/Pages 2 0 R>>"));
  obj(2, () => put(`<</Type/Pages/Count ${imgs.length}/Kids[${imgs.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}]>>`));
  imgs.forEach((im, i) => {
    const p = 3 + i * 3, w = im.width >= im.height ? 842 : 595, h = Math.round((w * im.height) / im.width), draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    obj(p, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I ${p + 2} 0 R>>>>/Contents ${p + 1} 0 R>>`));
    obj(p + 1, () => put(`<</Length ${draw.length}>>\nstream\n${draw}\nendstream`));
    obj(p + 2, () => { put(`<</Type/XObject/Subtype/Image/Width ${im.width}/Height ${im.height}/ColorSpace/${im.gray ? "DeviceGray" : "DeviceRGB"}/BitsPerComponent 8/Filter/DCTDecode/Length ${im.data.length}>>\nstream\n`); put(im.data); put("\nendstream"); });
  });
  const start = len, n = 3 + imgs.length * 3;
  put(`xref\n0 ${n}\n0000000000 65535 f \n${Array.from({ length: n - 1 }, (_, i) => `${String(offs[i + 1]).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${n}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`);
  return Buffer.concat(parts);
}
