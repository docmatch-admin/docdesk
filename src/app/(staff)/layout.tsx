import { NavLink } from "./nav-link";
import { redirect } from "next/navigation";
import { appointmentCallCounts } from "@/lib/appointment-store";
import { getAuthUser, getStaffContext } from "@/lib/auth";
import { AppointmentBadge } from "./appointment-badge";
import { LabBadge } from "./lab-badge";
import { DepositBadge } from "./deposit-badge";
import { HealthBookBadge } from "./health-book-badge";
import { ChatBadge } from "./chat-badge";
import { labUnmatchedCount } from "@/lib/lab-results-store";
import { HealthBanner } from "./health-banner";
import { QuotaBanner } from "./quota-banner";
import { Icon } from "./icons";
import { NavToggle } from "./nav-toggle";
import { MobileNav } from "./mobile-nav";
import { PushKeeper, StaffBanners } from "./push-control";
import { PreferencesProvider, ThemeQuickToggle } from "./preferences";
import { loadPreferences } from "@/lib/preferences-store";
import { canOpenSettings } from "@/lib/settings-access";
import { PushToggle } from "./push-toggle";
import { SignOut } from "./sign-out";
import { TodayScore } from "./today-score";
import { WaitingAlert } from "./waiting-alert";
import { RepeatPrompt } from "./repeat-prompt";
import { WhatsNewButton, WhatsNewProvider } from "./whats-new";
import { allWhatsNew, shouldShowWhatsNew, unseenWhatsNew } from "@/lib/whats-new";
import { loadWhatsNewState } from "@/lib/whats-new-store";
import { bangkokToday } from "@/lib/appointment-rules";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  // ถาม Supabase Auth ครั้งเดียว — หน้าลูกเรียก getStaffContext ซ้ำได้จาก cache ของคำขอนี้
  const user = await getAuthUser();
  if (!user) redirect("/login");
  const me = await getStaffContext();
  if (!me) {
    return (
      <div className="login">
        <div className="card login-card">
          <b>บัญชีนี้ใช้งานไม่ได้</b>
          <p className="muted small">บัญชีถูกปิดหรือยังไม่ได้เพิ่มเป็นเจ้าหน้าที่ กรุณาติดต่อผู้ดูแลระบบ</p>
          <SignOut />
        </div>
      </div>
    );
  }
  if (me.mustChangePassword) redirect("/change-password");
  const isAdmin = me.role === "admin";
  // ห้องยาเห็นเฉพาะเมนูนัดหมาย
  const chatStaff = me.role !== "pharmacy";
  // ตัวเลข badge แชทไม่คำนวณที่นี่ (layout ทำงานทุกครั้งที่โหลดหน้า) — badge ดึงเองครั้งเดียว หรือรับจากหน้าแชท
  const [calls, prefs, labUnmatched, wn] = await Promise.all([
    appointmentCallCounts().catch(() => ({ total: 0, mustCall: 0, reschedule: 0 })),
    loadPreferences(me.id),
    chatStaff ? labUnmatchedCount().catch(() => 0) : Promise.resolve(0),
    loadWhatsNewState(me.id).catch(() => null),
  ]);
  // "มีอะไรใหม่": เด้งตอนเปิดแอปครั้งแรกของวัน (เวลาไทย) ถ้ามีอัปเดตที่ยังไม่อ่าน · โหลดสถานะไม่ได้ = ไม่เด้ง
  const today = bangkokToday();
  const unseen = wn ? unseenWhatsNew(me.role, wn.seen) : [];
  const firstOpenToday = !!wn && wn.lastOpenDay !== today;
  const autoOpen = !!wn && shouldShowWhatsNew(wn.lastOpenDay, today, unseen.length);

  return (
    <PreferencesProvider userId={me.id} initial={prefs}>
    <WhatsNewProvider autoOpen={autoOpen} firstOpenToday={firstOpenToday} unseen={unseen} all={allWhatsNew(me.role)}>
    <div className="staff-root">
      <HealthBanner />
      <QuotaBanner />
      {/* ติดตั้งแอปก่อน แล้วค่อยชวนเปิดแจ้งเตือน · PushKeeper: สมัครใหม่ถ้า subscription หาย + ตัวเลขบนไอคอนแอป */}
      <StaffBanners />
      <PushKeeper />
      <div className="shell">
      <nav className="nav">
        <div className="brand"><span className="nav-label">Doc<span>Desk</span></span><span className="brand-short" aria-hidden="true">D</span></div>
        {chatStaff && <NavLink href="/inbox" title="แชท"><span className="nav-icon" aria-hidden="true"><Icon name="chat" size={20} /></span><span className="nav-label">แชท</span><ChatBadge /></NavLink>}
        <NavLink href="/appointments" title="นัดหมาย">
          <span className="nav-icon" aria-hidden="true"><Icon name="calendar" size={20} /></span><span className="nav-label">นัดหมาย</span>
          <AppointmentBadge initial={calls} />
        </NavLink>
        {chatStaff && <NavLink href="/lab-results" title="ผลแล็บ"><span className="nav-icon" aria-hidden="true"><Icon name="flask" size={20} /></span><span className="nav-label">ผลแล็บ</span><LabBadge initial={labUnmatched} /></NavLink>}
        <NavLink href="/health-book" title="สมุดสุขภาพ"><span className="nav-icon" aria-hidden="true"><Icon name="heartPulse" size={20} /></span><span className="nav-label">สมุดสุขภาพ</span><HealthBookBadge /></NavLink>
        {chatStaff && <NavLink href="/deposits" title="เงินมัดจำ"><span className="nav-icon" aria-hidden="true"><Icon name="receipt" size={20} /></span><span className="nav-label">เงินมัดจำ</span><DepositBadge /></NavLink>}
        {chatStaff && <NavLink href="/reports" title="รายงาน"><span className="nav-icon" aria-hidden="true"><Icon name="chart" size={20} /></span><span className="nav-label">รายงาน</span></NavLink>}
        {isAdmin && <NavLink live href="/sensitive-log" title="ประวัติแชทลับ"><span className="nav-icon" aria-hidden="true"><Icon name="lock" size={20} /></span><span className="nav-label">ประวัติแชทลับ</span></NavLink>}
        {canOpenSettings(me.role) && <NavLink href="/settings" title="ตั้งค่า"><span className="nav-icon" aria-hidden="true"><Icon name="settings" size={20} /></span><span className="nav-label">ตั้งค่า</span></NavLink>}
        {isAdmin && <NavLink href="/knowledge" title="ฐานข้อมูล & คำตอบ"><span className="nav-icon" aria-hidden="true"><Icon name="book" size={20} /></span><span className="nav-label">ฐานข้อมูล &amp; คำตอบ</span></NavLink>}
        <div className="nav-foot">
          {/* ตอนย่อเมนูซ่อนส่วนนี้ เหลือแค่ปุ่มขยาย */}
          <div className="nav-extra">
            {chatStaff && <TodayScore meId={me.id} />}
            {chatStaff && <WaitingAlert meId={me.id} />}
            <PushToggle />
            <ThemeQuickToggle />
            <WhatsNewButton />
            <div className="muted small">{me.displayName}</div>
            <SignOut />
          </div>
          <NavToggle />
        </div>
      </nav>
      <main className="main">{children}</main>
      </div>
      <MobileNav chatStaff={chatStaff} calls={calls} labUnmatched={labUnmatched} />
      {/* นอก .nav: เมนูซ้ายซ่อนบนมือถือ/ตอนย่อ (display: none) ทำให้ popup ที่อยู่ข้างในไม่แสดง */}
      <RepeatPrompt />
    </div>
    </WhatsNewProvider>
    </PreferencesProvider>
  );
}
