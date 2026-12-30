"use client";

import { useLayoutEffect, useState, type RefObject } from "react";
import { rowsThatFit } from "@/lib/health-book-staff-rules";
import { LAB_PAGE_SIZE } from "@/lib/lab-results-rules";

/** ความสูงหัวตาราง / แถวปกติ เท่ากับหน้าสมุดสุขภาพ */
const HEAD_H = 34, ROW_H = 37;

/** คอม: จำนวนแถวที่ใส่ในกล่องตารางได้พอดี แล้วยืดแถวให้เต็มกล่อง (เหมือนหน้าสมุดสุขภาพ) · มือถือ 12 · null = ยังไม่ได้วัด */
export function useFitRows(ref: RefObject<HTMLElement | null>, on = true): number | null {
  const [size, setSize] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!on) return;
    const el = ref.current;
    const desktop = window.matchMedia("(min-width: 900px)");
    const measure = () => {
      if (!el || !desktop.matches || !el.clientHeight) { el?.style.removeProperty("--lab-row-h"); setSize((cur) => cur ?? LAB_PAGE_SIZE); return; }
      const n = rowsThatFit(el.clientHeight, HEAD_H, ROW_H);
      el.style.setProperty("--lab-row-h", `${Math.max(ROW_H, (el.clientHeight - HEAD_H) / n).toFixed(2)}px`);
      setSize(n);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (el) ro.observe(el);
    desktop.addEventListener("change", measure);
    return () => { ro.disconnect(); desktop.removeEventListener("change", measure); };
  }, [ref, on]);
  return size;
}
