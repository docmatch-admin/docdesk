/** รูปและสีของเม็ดยาจริง (เทสต์ scripts/drug-looks.test.mjs) · ไม่มีข้อมูล = สีกลาง ไม่เดาสี */
export type LookShape = "round" | "oval" | "oblong" | "capsule";
export const LOOK_SHAPES: { key: LookShape; label: string }[] = [
  { key: "round", label: "เม็ดกลม" }, { key: "oval", label: "เม็ดรี" }, { key: "oblong", label: "เม็ดยาว" }, { key: "capsule", label: "แคปซูล" },
];
export const LOOK_COLORS = {
  white: ["ขาว", "#ffffff"], cream: ["ครีม", "#f6e7c1"], yellow: ["เหลือง", "#ffd23f"], orange: ["ส้ม", "#f58a2c"], pink: ["ชมพู", "#f7a3bb"], red: ["แดง", "#d9363e"],
  brown: ["น้ำตาล", "#8a5a3b"], green: ["เขียว", "#5bb974"], blue: ["ฟ้า", "#6aa9f0"], purple: ["ม่วง", "#a98be0"], gray: ["เทา", "#aab0bd"], black: ["ดำ", "#33363f"],
} as const;
export type LookColor = keyof typeof LOOK_COLORS;
export interface DrugLook { shape: LookShape; c1: LookColor; c2: LookColor | null; /** มีขีดกลางบนเม็ดจริง (เก็บเฉพาะเมื่อมี · แคปซูลไม่มี) */ scored?: true; /** เม็ดเคลือบ: ผิวเงา ไม่มีขอบใน เช่น วิตามิน */ coated?: true }

const isColor = (v: unknown): v is LookColor => typeof v === "string" && Object.hasOwn(LOOK_COLORS, v);
/** ตรวจค่าที่ส่งมา · สีที่ 2 ใช้เฉพาะแคปซูล และไม่เก็บถ้าเหมือนสีแรก */
export function parseLook(v: unknown): DrugLook | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const shape = LOOK_SHAPES.find((s) => s.key === o.shape)?.key;
  if (!shape || !isColor(o.c1)) return null;
  return { shape, c1: o.c1, c2: shape === "capsule" && isColor(o.c2) && o.c2 !== o.c1 ? o.c2 : null, ...(o.scored === true && shape !== "capsule" ? { scored: true as const } : {}), ...(o.coated === true && shape !== "capsule" ? { coated: true as const } : {}) };
}
/** "เม็ดกลม สีเหลือง" · "แคปซูล สีแดง-ชมพู" */
export const lookText = (l: DrugLook) => `${LOOK_SHAPES.find((s) => s.key === l.shape)!.label} สี${LOOK_COLORS[l.c1][0]}${l.c2 ? `-${LOOK_COLORS[l.c2][0]}` : ""}${l.coated ? " เคลือบ" : ""}${l.scored ? " มีขีดกลาง" : ""}`;

export interface LookRow { icode: string; from_date: string; shape: string; color1: string; color2: string | null; scored?: boolean | null; coated?: boolean | null }
/** หน้าตาที่ใช้ ณ วันที่จ่าย: แถวล่าสุดที่ไม่เกินวันนั้น · ยังไม่มี = null */
export function lookOn(rows: LookRow[], icode: string, day: string): DrugLook | null {
  const r = rows.filter((x) => x.icode === icode && x.from_date <= day).sort((a, b) => b.from_date.localeCompare(a.from_date))[0];
  return r ? parseLook({ shape: r.shape, c1: r.color1, c2: r.color2, scored: r.scored, coated: r.coated }) : null;
}
/** ชนิดยาจากหน่วยใน iService · เม็ด ขวด หลอดฉีด และหน่วยอื่น = null (ดูจากชื่อกับขนาดยาต่อ) */
export type UnitKind = "capsule" | "tube" | "jar" | "sachet";
const UNITS: [RegExp, UnitKind][] = [
  [/^(CAPS?|CAPSULES?|แคปซูล)$/, "capsule"], [/^(TUBES?|หลอด)$/, "tube"], [/^(JARS?|กระปุก|ตลับ)$/, "jar"], [/^(SAC|SACS|SACHETS?|PACK|ซอง)$/, "sachet"],
];
/** ตัดจุดกับสระ/วรรณยุกต์ที่พิมพ์ติดหน้าหน่วยมา (มีจริงในทะเบียนยา: "ฺฺJAR") */
export function unitKind(unit: string | null | undefined): UnitKind | null {
  const u = (unit ?? "").trim().replace(/^[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]+|\.$/g, "").toUpperCase();
  return UNITS.find(([re]) => re.test(u))?.[1] ?? null;
}
