import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { thaiFullDate } from "@/lib/appointment-rules";
import { bahtText, DEPOSIT_STATUS_LABEL, formatBaht } from "@/lib/deposit-rules";
import { publicDeposit } from "@/lib/deposit-store";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "ใบรับเงินมัดจำ", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const dateTime = (iso: string | null) => iso
  ? new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) + " น."
  : "-";

/** ใบรับเงินมัดจำ: ลิงก์ที่ส่งให้ลูกค้าในแชท เปิดได้โดยไม่ต้องล็อกอิน (โทเคนสุ่ม) · พิมพ์ 80mm ได้ */
export default async function DepositReceiptPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ print?: string }> }) {
  const { token } = await params;
  const { print } = await searchParams;
  const r = await publicDeposit(token);
  if (!r) notFound();
  const d = r.deposit;
  return (
    <main className="dep-receipt-page">
      <article className="dep-receipt">
        <header className="dep-r-head">
          <div className="dep-r-clinic">{r.clinic.name}</div>
          {r.clinic.address && <div className="dep-r-small">{r.clinic.address}</div>}
          {r.clinic.phone && <div className="dep-r-small">โทร {r.clinic.phone}</div>}
          <h1>ใบรับเงินมัดจำ</h1>
        </header>
        <dl className="dep-r-rows">
          <div><dt>เลขที่</dt><dd>{d.receipt_no}</dd></div>
          <div><dt>วันที่ออก</dt><dd>{dateTime(d.created_at)}</dd></div>
          <div><dt>ได้รับเงินจาก</dt><dd>{d.customer_name}</dd></div>
          {d.service && <div><dt>บริการที่จอง</dt><dd>{d.service}</dd></div>}
          {d.appoint_date && <div><dt>วันนัด</dt><dd>{thaiFullDate(d.appoint_date)}</dd></div>}
          <div><dt>ชำระโดย</dt><dd>โอนเงิน{d.bank ? ` (${d.bank})` : ""}</dd></div>
          <div><dt>วันเวลาที่โอน</dt><dd>{dateTime(d.paid_at)}</dd></div>
        </dl>
        <div className="dep-r-amount">
          <span>จำนวนเงิน</span>
          <b>{formatBaht(d.amount)} บาท</b>
        </div>
        <div className="dep-r-words">({bahtText(d.amount)})</div>
        {d.status !== "open" && (
          <div className="dep-r-status">สถานะ: {DEPOSIT_STATUS_LABEL[d.status]}{d.status === "used" && d.used_receipt_no ? ` · หักในใบเสร็จ ${d.used_receipt_no}` : ""}</div>
        )}
        <p className="dep-r-note">เงินมัดจำนี้จะหักจากค่าบริการในวันที่มารับบริการ</p>
        <div className="dep-r-sign"><span>ผู้รับเงิน</span><span className="dep-r-line" /></div>
      </article>
      <PrintButton auto={print === "1"} />
    </main>
  );
}
