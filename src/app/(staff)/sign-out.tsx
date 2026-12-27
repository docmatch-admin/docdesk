"use client";
import { useRouter } from "next/navigation";
import { clearSnapshots } from "@/lib/snapshot";
import { supabaseBrowser } from "@/lib/supabase/browser";

export function SignOut() {
  const router = useRouter();
  return (
    <button
      className="btn ghost small"
      onClick={async () => {
        clearSnapshots();
        await supabaseBrowser().auth.signOut();
        router.replace("/login");
      }}
    >
      ออกจากระบบ
    </button>
  );
}
