"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { useUI } from "@/lib/ui";

export default function FooterClientAccess() {
  const { user } = useAuth();
  const { openAuth } = useUI();

  if (user) return <Link href="/dashboard" prefetch={false}>Client dashboard</Link>;

  return (
    <button type="button" className="hx-footer-signin" onClick={() => openAuth("login")}>
      Client sign in
    </button>
  );
}
