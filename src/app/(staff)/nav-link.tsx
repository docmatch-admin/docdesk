"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ComponentProps } from "react";

/**
 * ลิงก์เมนู: โหลดโครงหน้าไว้ก่อนเมื่อชี้/แตะ/โฟกัส กดแล้วเปิดทันที (ไม่โหลดทุกหน้าล่วงหน้า)
 * live = หน้าที่ข้อมูลมากับโครงหน้า ต้องสดเสมอ ไม่โหลดไว้ก่อน
 */
export function WarmLink({ live = false, ...props }: Omit<ComponentProps<typeof Link>, "prefetch"> & { live?: boolean }) {
  const [warm, setWarm] = useState(false);
  const heat = () => { if (!live) setWarm(true); };
  return <Link {...props} prefetch={warm} onMouseEnter={heat} onTouchStart={heat} onFocus={heat} />;
}

/** ลิงก์เมนูซ้าย: หน้าที่เปิดอยู่ไฮไลต์ (aria-current="page") ให้รู้ว่าอยู่หน้าไหน */
export function NavLink({ href, title, live, children }: { href: string; title: string; live?: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const on = path === href || path.startsWith(`${href}/`);
  return <WarmLink href={href} title={title} live={live} aria-current={on ? "page" : undefined}>{children}</WarmLink>;
}
