import { NextResponse } from "next/server";
import {
  HbError, addMed, appointmentsData, confirmAppointment, requestReschedule, newBookingOptions, requestNewBooking, cancelBookingRequest, rescheduleOptions, addPerson, addVaccine, addVital, deleteVital, historyData, homeData, labAdviceRequest, labData, labOwner, ekgData, ekgFile, ekgOwner, lineUserFromToken, markDose, medsData, usePrn,
  setHeight, startBook, trendData, pointsData, redeemReward, cancelRedeem, startClinicMed, requestMed, updateMed, updatePrefs, vaccinesData, visitData, vitalsData,
} from "@/lib/health-book-store";

export const runtime = "nodejs";

/**
 * สมุดสุขภาพ (หน้า LIFF /health): POST { action, idToken, ...ค่าของ action }
 * ทุก action ตรวจ LINE ID token ก่อน แล้วตรวจว่าคนที่ขอดูอยู่ในบัญชี LINE นี้ (ใน store)
 */
const ACTIONS: Record<string, (userId: string, b: Record<string, unknown>) => Promise<unknown>> = {
  home: (u, b) => homeData(u, b.subject),
  start: (u, b) => startBook(u, b.displayName),
  prefs: (u, b) => updatePrefs(u, b),
  addPerson: (u, b) => addPerson(u, b),
  meds: (u, b) => medsData(u, b.subject),
  addMed: (u, b) => addMed(u, b),
  updateMed: (u, b) => updateMed(u, b),
  startClinicMed: (u, b) => startClinicMed(u, b),
  requestMed: (u, b) => requestMed(u, b),
  dose: (u, b) => markDose(u, b),
  usePrn: (u, b) => usePrn(u, b),
  vitals: (u, b) => vitalsData(u, b.subject, b.kind, Date.now(), b.range),
  addVital: (u, b) => addVital(u, b),
  deleteVital: (u, b) => deleteVital(u, b),
  vaccines: (u, b) => vaccinesData(u, b.subject),
  addVaccine: (u, b) => addVaccine(u, b),
  history: (u, b) => historyData(u, b.subject, b.kind, b.before),
  visit: (u, b) => visitData(u, b.subject, b.vn),
  lab: (u, b) => labData(u, b.subject, b.id, b.poll === true),
  labOwner: (u, b) => labOwner(u, b.id),
  ekg: (u, b) => ekgData(u, b.subject, b.id),
  ekgFile: (u, b) => ekgFile(u, b.subject, b.id),
  ekgOwner: (u, b) => ekgOwner(u, b.id),
  labAdvice: (u, b) => labAdviceRequest(u, b.subject, b.id, b.kind),
  setHeight: (u, b) => setHeight(u, b),
  trend: (u, b) => trendData(u, b.subject, b.name, b.unit),
  appts: (u) => appointmentsData(u),
  apptConfirm: (u, b) => confirmAppointment(u, b.id),
  apptOptions: (u, b) => rescheduleOptions(u, b.id),
  apptReschedule: (u, b) => requestReschedule(u, b),
  bookOptions: (u) => newBookingOptions(u),
  bookRequest: (u, b) => requestNewBooking(u, b),
  bookCancel: (u, b) => cancelBookingRequest(u, b.id),
  points: (u, b) => pointsData(u, b.subject),
  redeem: (u, b) => redeemReward(u, b),
  redeemCancel: (u, b) => cancelRedeem(u, b),
};

export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const fn = b && typeof b.action === "string" ? ACTIONS[b.action] : undefined;
  if (!b || !fn) return NextResponse.json({ error: "bad request" }, { status: 400 });
  try {
    const userId = await lineUserFromToken(b.idToken);
    return NextResponse.json(await fn(userId, b), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof HbError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("health-book", b.action, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง" }, { status: 500 });
  }
}
