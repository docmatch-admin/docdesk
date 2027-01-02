import { useId, type ReactNode } from "react";
import type { PillShape } from "@/lib/home-looks-rules";
import { LOOK_COLORS, type DrugLook } from "@/lib/drug-look-rules";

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
      {shape === "capsule" ? <path d="M26 15h11a11 11 0 010 22H26z" fill={b} stroke={stroke} strokeWidth="1.6" /> : look?.coated ? <path d={shape === "round" ? "M14.5 23a12.5 12.5 0 018.5-8.5" : shape === "oval" ? "M11 23.5a17 10 0 0110-6" : "M12 20.5h15"} fill="none" stroke={look.c1 === "white" || look.c1 === "cream" ? "#c9d2e4" : "#fff"} strokeOpacity=".85" strokeWidth="3.2" strokeLinecap="round" />
        : shape !== "oblong" ? <ellipse cx="26" cy="26" rx={shape === "round" ? 13.5 : 16} ry={shape === "round" ? 13.5 : 9.5} fill="none" stroke={stroke} strokeOpacity={look ? 0.4 : 0.7} strokeWidth="1.2" /> : null}
      {whole && look?.scored ? <path d={shape === "round" ? "M26 9v34" : shape === "oval" ? "M26 12.5v27" : "M26 16.5v19"} fill="none" stroke="rgba(20, 35, 92, .62)" strokeWidth="2.2" /> : null}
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

const SH = { fill: "var(--pillSh, #b4c2e2)" }, BODY = { fill: "var(--pill, #fff)", stroke: "var(--pillSh, #b4c2e2)" }, BLUE = { fill: "var(--happi, #2f5fd0)" };
/** ยาที่ไม่ใช่เม็ด: รูปภาชนะ สีกลาง ไม่ใช่สีของจริง */
const OTHER = {
  drop: <><path d="M26 5C34 16 40 23 40 31a14 14 0 01-28 0C12 23 18 16 26 5z" style={BLUE} /><path d="M19 31a7 7 0 006 7" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="3.5" strokeLinecap="round" /></>,
  bottle: <><rect x="18" y="5" width="16" height="9" rx="2.5" style={BLUE} /><path d="M19 14h14l4 7v21a4 4 0 01-4 4H19a4 4 0 01-4-4V21z" style={BODY} strokeWidth="2" /><rect x="16" y="25" width="20" height="12" style={SH} /></>,
  tube: <g transform="rotate(35 26 26)"><path d="M15 4h22l-3.5 32h-15z" style={BODY} strokeWidth="2" strokeLinejoin="round" /><path d="M14 2.5h24v5H14z" style={SH} /><path d="M17.3 16h17.4l-1.1 10H18.4z" style={SH} /><rect x="19.5" y="37" width="13" height="11" rx="2.5" style={BLUE} /></g>,
  jar: <><rect x="9" y="11" width="34" height="11" rx="3.5" style={BLUE} /><path d="M11 23h30v13a6 6 0 01-6 6H17a6 6 0 01-6-6z" style={BODY} strokeWidth="2" /><rect x="12" y="28" width="28" height="7" style={SH} /></>,
  inhaler: <><path d="M17 20h17v19a4 4 0 01-4 4H9a3 3 0 01-3-3v-6a3 3 0 013-3h8z" style={BLUE} /><rect x="19" y="5" width="13" height="15" rx="3" style={BODY} strokeWidth="2" /><path d="M9.5 34v6" stroke="#fff" strokeOpacity=".75" strokeWidth="2.5" strokeLinecap="round" /></>,
  sachet: <><path d="M12 5h28v42H12z" style={BODY} strokeWidth="2" strokeLinejoin="round" /><path d="M12 5h28v6H12zM12 41h28v6H12z" style={SH} /><path d="M26 18c4 5 6 7.5 6 10.5a6 6 0 01-12 0C20 25.5 22 23 26 18z" style={BLUE} /></>,
};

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
      ? <g transform="rotate(-35 26 26)"><rect x="4" y="15" width="44" height="22" rx="11" style={{ fill: sh }} /><path d="M26 15h11a11 11 0 010 22H26z" style={{ fill: body }} /><rect x="4" y="15" width="44" height="22" rx="11" fill="none" style={{ stroke: sh }} strokeWidth="2" /></g>
      : <One look={face} part={part} />;
    const two = amount > 1 && amount <= 2;
    return (
      <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
        {two ? <><g transform="translate(-1 -1) scale(.62)">{one(1)}</g><g transform="translate(20.5 20.5) scale(.62)">{one(amount - 1)}</g></> : one(amount > 2 ? 1 : amount)}
        {amount > 2 ? <><circle cx="41" cy="41" r="10.5" style={{ fill: "var(--a, #14235c)" }} /><text x="41" y="46" textAnchor="middle" fontSize="14" fontWeight="700" style={{ fill: "var(--at, #fff)" }}>{amount}</text></> : null}
      </svg>
    );
  }
  return <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">{OTHER[kind as keyof typeof OTHER] ?? OTHER.bottle}</svg>;
}
