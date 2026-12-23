"use client";
// ช่องวันที่: แสดงแบบ วัน/เดือน/ปี "23/12/69" (พ.ศ. 2 หลัก) ทุกเครื่อง ไม่ขึ้นกับภาษาของเบราว์เซอร์
// ใช้ <input type="date"> ตัวจริงเป็นกล่อง (ขนาด ขอบ ไอคอนปฏิทินตามที่หน้าเดิมจัดไว้) แค่ซ่อนตัวเลขของเบราว์เซอร์แล้ววางข้อความไทยทับ
// คลิกที่ไหนในกล่องก็เปิดปฏิทินของเครื่อง
import { useLayoutEffect, useRef, type InputHTMLAttributes } from "react";
import { dmy } from "@/lib/date-format";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> & {
  value: string; onChange: (v: string) => void; placeholder?: string;
};

export function DateInput({ value, onChange, placeholder = "วว/ดด/ปป", className, style, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const txt = useRef<HTMLSpanElement>(null);
  // ข้อความวางตรงตำแหน่งตัวเลขเดิมพอดี (ใช้ padding/ขอบ/ฟอนต์ของกล่องจริง)
  useLayoutEffect(() => {
    const i = ref.current, t = txt.current;
    if (!i || !t) return;
    const c = getComputedStyle(i);
    t.style.paddingLeft = `${parseFloat(c.paddingLeft) + parseFloat(c.borderLeftWidth)}px`;
    t.style.fontFamily = c.fontFamily; t.style.fontSize = c.fontSize; t.style.fontWeight = c.fontWeight; t.style.letterSpacing = c.letterSpacing;
  });
  return (
    <span className="date-input" style={style}>
      <input
        ref={ref}
        {...rest}
        type="date"
        className={className}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* เบราว์เซอร์เก่า */ } }}
      />
      <span ref={txt} className={`date-input-text${value ? "" : " ph"}`} aria-hidden="true">{value ? dmy(value) : placeholder}</span>
    </span>
  );
}
