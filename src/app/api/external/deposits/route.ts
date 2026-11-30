import { NextResponse } from "next/server";
import { CORS, denyExternal } from "@/lib/deposit-api-auth";
import { findOpenDeposits } from "@/lib/deposit-store";

export const runtime = "nodejs";
export const OPTIONS = () => new NextResponse(null, { status: 204, headers: CORS });

/** ระบบใบเสร็จค้นมัดจำค้าง ?hn=&phone=&name= */
export async function GET(req: Request) {
  const denied = denyExternal(req);
  if (denied) return new NextResponse(denied.body, { status: denied.status, headers: CORS });
  const u = new URL(req.url).searchParams;
  return NextResponse.json({ deposits: await findOpenDeposits({ hn: u.get("hn"), phone: u.get("phone"), name: u.get("name") }) }, { headers: CORS });
}
