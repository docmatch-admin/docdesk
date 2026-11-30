import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { thaiFullDate } from "@/lib/appointment-rules";
import { bahtText, DEPOSIT_STATUS_LABEL, formatBaht, RECEIPT_HEADER } from "@/lib/deposit-rules";
import { publicDeposit } from "@/lib/deposit-store";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "ใบรับเงินมัดจำ", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const dateTime = (iso: string | null) => iso
  ? new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) + " น."
  : "-";

/** ใบรับเงินมัดจำ: หน้าตาเดียวกับใบเสร็จ thermal 80mm ของระบบใบเสร็จ (หัวกระดาษ/ตัวอักษร/เส้นประ/ยอดรวม/ผู้รับเงิน)
 *  ลิงก์ที่ส่งให้ลูกค้าในแชท เปิดได้โดยไม่ต้องล็อกอิน (โทเคนสุ่ม) */
export default async function DepositReceiptPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ print?: string }> }) {
  const { token } = await params;
  const { print } = await searchParams;
  const r = await publicDeposit(token);
  if (!r) notFound();
  const d = r.deposit;
  return (
    <main className="dep-receipt-page">
      <article className="dep-receipt">
        <div className="dep-t-center dep-t-clinic">{RECEIPT_HEADER.name}</div>
        <div className="dep-t-center dep-t-sub">เลขที่ใบอนุญาต {RECEIPT_HEADER.license}</div>
        <div className="dep-t-center dep-t-sub">{RECEIPT_HEADER.addressLine1}</div>
        <div className="dep-t-center dep-t-sub">{RECEIPT_HEADER.addressLine2}</div>
        <div className="dep-t-dash" />
        <div className="dep-t-center dep-t-title">ใบรับเงินมัดจำ</div>
        <div className="dep-t-row"><span>เลขที่</span><span>{d.receipt_no}</span></div>
        <div className="dep-t-row"><span>วันที่</span><span>{dateTime(d.created_at)}</span></div>
        <div className="dep-t-row"><span>ผู้ป่วย</span><span>{d.customer_name}</span></div>
        {d.hn && <div className="dep-t-row"><span>HN</span><span>{d.hn}</span></div>}
        <div className="dep-t-dash" />
        <div className="dep-t-itemDesc">เงินมัดจำจองบริการ{d.service ? ` · ${d.service}` : ""}</div>
        <div className="dep-t-itemAmt"><span /><span>{formatBaht(d.amount)}</span></div>
        {d.appoint_date && <div className="dep-t-itemNote">วันนัด {thaiFullDate(d.appoint_date)}</div>}
        <div className="dep-t-itemNote">โอนเมื่อ {dateTime(d.paid_at)}{d.bank ? ` · ${d.bank}` : ""}</div>
        <div className="dep-t-dash" />
        <div className="dep-t-total"><span>รวมเงิน</span><span>{formatBaht(d.amount)} บาท</span></div>
        <div className="dep-t-words">{bahtText(d.amount)}</div>
        <div className="dep-t-dash" />
        <div className="dep-t-pay">ชำระเงินโดย: โอนเงิน</div>
        {d.status !== "open" && (
          <div className="dep-t-status">สถานะ: {DEPOSIT_STATUS_LABEL[d.status]}{d.status === "used" && d.used_receipt_no ? ` · หักในใบเสร็จ ${d.used_receipt_no}` : ""}</div>
        )}
        <div className="dep-t-dash" />
        <div className="dep-t-note">เงินมัดจำนี้จะหักจากค่าบริการในวันที่มารับบริการ</div>
        <div className="dep-t-footer">ขอบคุณที่ใช้บริการ<br />ผู้รับเงิน: {r.collector ?? ""}</div>
      </article>
      <PrintButton auto={print === "1"} />
    </main>
  );
}
