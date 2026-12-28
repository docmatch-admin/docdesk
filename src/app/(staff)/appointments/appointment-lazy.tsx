"use client";

import dynamic from "next/dynamic";

/** ฟอร์มนัดและแผงรายละเอียดนัด สำหรับหน้าแชทและหน้าต่างที่เด้ง: โหลดโค้ดตอนกดเปิด (แอปเปิดเร็วขึ้น) */
const Loading = () => <div className="muted small" role="status">กำลังโหลดฟอร์มนัด…</div>;
export const AppointmentForm = dynamic(() => import("./appointment-form").then((m) => m.AppointmentForm), { ssr: false, loading: Loading });
export const AppointmentDrawer = dynamic(() => import("./appointment-drawer").then((m) => m.AppointmentDrawer), { ssr: false });
