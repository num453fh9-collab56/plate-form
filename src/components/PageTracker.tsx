"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { ANALYTICS_CHOICE_EVENT, ANALYTICS_CHOICE_KEY } from "@/lib/analytics-consent";

const PRIVATE_SECTIONS = /^\/(?:admin|auth|dashboard|invoices|notifications|portal|projects|reset-password|settings|user)(?:\/|$)/;

export default function PageTracker() {
  const path = usePathname();

  useEffect(() => {
    if (!path || PRIVATE_SECTIONS.test(path)) return;

    let stop: (() => void) | undefined;
    let pending = false;
    let disposed = false;
    let allowed = false;
    const sync = () => {
      allowed = false;
      try {
        allowed = localStorage.getItem(ANALYTICS_CHOICE_KEY) === "allow";
      } catch {}
      if (allowed && !stop && !pending) {
        pending = true;
        void import("@/lib/analytics").then(({ startTracking }) => {
          if (!disposed && allowed) stop = startTracking(path);
        }).catch(() => {
          console.warn("Unable to load analytics");
        }).finally(() => { pending = false; });
      }
      if (!allowed && stop) {
        stop();
        stop = undefined;
      }
    };

    sync();
    window.addEventListener(ANALYTICS_CHOICE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      disposed = true;
      window.removeEventListener(ANALYTICS_CHOICE_EVENT, sync);
      window.removeEventListener("storage", sync);
      stop?.();
    };
  }, [path]);

  return null;
}
