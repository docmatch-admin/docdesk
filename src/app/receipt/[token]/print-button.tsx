"use client";

import { useEffect } from "react";

export function PrintButton({ auto }: { auto: boolean }) {
  useEffect(() => { if (auto) setTimeout(() => window.print(), 300); }, [auto]);
  return <button type="button" className="btn primary dep-r-print" onClick={() => window.print()}>พิมพ์ / บันทึก PDF</button>;
}
