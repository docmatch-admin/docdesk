import { useId, type ReactNode } from "react";
import { LOOK_COLORS, type DrugLook } from "@/lib/drug-look-rules";

export type PillShape = "tablet" | "capsule" | "drop" | "bottle";
const EDGE = "rgba(20, 35, 92, .38)";

/** เม็ดยา 1 เม็ดหรือเศษของเม็ด · เศษ = ตัดตามรอยบาก ส่วนที่ไม่ต้องกินเป็นเส้นประ */
function One({ look, part }: { look?: DrugLook | null; part: number }) {
  const id = useId();
  const a = look ? LOOK_COLORS[look.c1][1] : "var(--pill, #fff)", b = look ? LOOK_COLORS[look.c2 ?? look.c1][1] : a;
  const shape = look?.shape ?? "oval", stroke = look ? EDGE : "var(--pillSh, #b4c2e2)";
  const outline = (p: Record<string, unknown>): ReactNode => shape === "round" ? <circle cx="26" cy="26" r="18" {...p} /> : shape === "oval" ? <ellipse cx="26" cy="26" rx="21" ry="14" {...p} />
    : <rect x="4" y={shape === "capsule" ? 15 : 16} width="44" height={shape === "capsule" ? 22 : 20} rx={shape === "capsule" ? 11 : 10} {...p} />;
  const whole = part >= 1 || shape === "capsule";
  const body = (
    <>
      {outline({ style: { fill: a }, stroke, strokeWidth: look ? 1.6 : 2 })}
      {shape === "capsule" ? <path d="M26 15h11a11 11 0 010 22H26z" fill={b} stroke={stroke} strokeWidth="1.6" /> : whole && shape !== "round" ? <path d={shape === "oval" ? "M26 12.5v27" : "M26 16.5v19"} style={{ stroke }} strokeWidth={look ? 1.6 : 2} />
        : shape === "round" ? <circle cx="26" cy="26" r="13.5" fill="none" stroke={stroke} strokeOpacity=".4" strokeWidth="1.2" /> : null}
    </>
  );
  // ครึ่ง = ซีกซ้าย · 1/4 = มุมซ้ายบน · 3/4 = ขาดมุมขวาล่าง
  // เม็ดยาวหักตามขวางเท่านั้น
  const x = 4 + 44 * part;
  const cut = shape === "oblong" ? `M0 0H${x}V52H0Z` : part > 0.6 ? "M0 0H52V26H26V52H0Z" : part > 0.4 ? "M0 0H26V52H0Z" : "M0 0H26V26H0Z";
  const line = shape === "oblong" ? `M${x} 6V46` : part > 0.6 ? "M50 26H26V44" : part > 0.4 ? "M26 6V46" : "M26 6V26H4";
  return (
    <g transform={shape === "round" || (shape === "oval" && !look) ? undefined : `rotate(${shape === "capsule" ? -35 : shape === "oblong" ? -25 : 0} 26 26)`}>
      {whole ? body : (
        <>
          <clipPath id={id}><path d={cut} /></clipPath>
          <clipPath id={`${id}s`}>{outline({})}</clipPath>
          {outline({ fill: "none", stroke: "var(--m, #42527f)", strokeOpacity: 0.55, strokeWidth: 1.6, strokeDasharray: "3 3.5" })}
          <g clipPath={`url(#${id})`}>{body}</g>
          <path d={line} clipPath={`url(#${id}s)`} fill="none" stroke={EDGE} strokeWidth="2.4" />
        </>
      )}
    </g>
  );
}

/**
 * รูปยา: ตั้งสีจริงไว้แล้วใช้สีนั้น · ยังไม่ตั้งใช้สีกลางตามชนิดยา (ไม่เดาสี)
 * amount = จำนวนเม็ดต่อครั้ง: 0.5 ครึ่งเม็ด · 1.5 เม็ดเต็มกับครึ่งเม็ด · 2 สองเม็ด · มากกว่านั้นเขียนจำนวนกำกับ
 */
export function Pill({ kind, look, size, amount = 1 }: { kind: PillShape; look?: DrugLook | null; size: number; amount?: number }) {
  const sh = "var(--pillSh, #b4c2e2)", body = "var(--pill, #fff)";
  const face = look ?? (kind === "capsule" ? null : undefined);
  const count = kind === "tablet" || kind === "capsule" || look;
  if (count) {
    const one = (part: number) => face === null
      ? <g transform="rotate(-35 26 26)"><rect x="4" y="15" width="44" height="22" rx="11" style={{ fill: sh }} /><path d="M26 15h11a11 11 0 010 22H26z" style={{ fill: body }} /></g>
      : <One look={face} part={part} />;
    const two = amount > 1 && amount <= 2;
    return (
      <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
        {two ? <><g transform="translate(-1 -1) scale(.62)">{one(1)}</g><g transform="translate(20.5 20.5) scale(.62)">{one(amount - 1)}</g></> : one(amount > 2 ? 1 : amount)}
        {amount > 2 ? <><circle cx="41" cy="41" r="10.5" style={{ fill: "var(--a, #14235c)" }} /><text x="41" y="46" textAnchor="middle" fontSize="14" fontWeight="700" style={{ fill: "var(--at, #fff)" }}>{amount}</text></> : null}
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
      {kind === "drop" ? <><path d="M26 5C34 16 40 23 40 31a14 14 0 01-28 0C12 23 18 16 26 5z" style={{ fill: "var(--happi, #2f5fd0)" }} /><path d="M19 31a7 7 0 006 7" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="3.5" strokeLinecap="round" /></>
        : <><rect x="18" y="5" width="16" height="9" rx="2.5" style={{ fill: "var(--happi, #2f5fd0)" }} /><path d="M19 14h14l4 7v21a4 4 0 01-4 4H19a4 4 0 01-4-4V21z" style={{ fill: body }} /><rect x="15" y="25" width="22" height="12" style={{ fill: sh }} /></>}
    </svg>
  );
}
