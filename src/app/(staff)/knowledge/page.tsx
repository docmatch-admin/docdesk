import Link from "next/link";
import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth";
import { ImportsClient } from "../imports/imports-client";
import { PasteClient } from "../imports/paste/paste-client";
import { TeachClient } from "./teach-client";
import { ReplyReview } from "./reply-review";
import { KnowledgeClient } from "./knowledge-client";

type Tab = "kb" | "import" | "test" | "teach";

/** ฐานข้อมูล & คำตอบ + นำเข้าคำตอบ (เดิมเป็นเมนูแยก) ทั้งสองแท็บเฉพาะ admin เหมือนหน้าเดิม */
export default async function KnowledgePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  if ((await getStaffContext())?.role !== "admin") redirect("/inbox");
  const asked = (await searchParams).tab;
  const tab: Tab = asked === "import" ? "import" : asked === "test" || asked === "teach" ? asked : "kb";
  return (
    <div className="page">
      <h1>ฐานข้อมูล &amp; คำตอบ</h1>
      <nav className="tabs wide page-tabs" aria-label="ส่วนของหน้า">
        <Link href="/knowledge?tab=kb" className={tab === "kb" ? "on" : ""} aria-current={tab === "kb" ? "page" : undefined}>ฐานข้อมูล &amp; คำตอบ</Link>
        <Link href="/knowledge?tab=teach" className={tab === "teach" ? "on" : ""} aria-current={tab === "teach" ? "page" : undefined}>สอน AI</Link>
        <Link href="/knowledge?tab=import" className={tab === "import" ? "on" : ""} aria-current={tab === "import" ? "page" : undefined}>นำเข้าคำตอบ</Link>
        <Link href="/knowledge?tab=test" className={tab === "test" ? "on" : ""} aria-current={tab === "test" ? "page" : undefined}>ทดสอบคำตอบ AI</Link>
      </nav>
      {tab === "kb" ? (
        <>
          <p className="muted">AI ใช้ฐานข้อมูลคลินิกเป็นแหล่งหลัก (ข้อมูลล่าสุดเสมอ) และใช้คำตอบเดิมของเจ้าหน้าที่เป็นแบบอย่างสำนวน</p>
          <KnowledgeClient embedded />
        </>
      ) : tab === "teach" ? <TeachClient /> : tab === "test" ? <ReplyReview /> : (
        <div className="import-tab">
          <PasteClient embedded />
          <ImportsClient embedded />
        </div>
      )}
    </div>
  );
}
