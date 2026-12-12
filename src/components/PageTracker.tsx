"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { ANALYTICS_CHOICE_EVENT, ANALYTICS_CHOICE_KEY, startTracking } from "@/lib/analytics";

const PRIVATE_SECTIONS = /^\/(?:admin|auth|dashboard|invoices|notifications|portal|projects|reset-password|settings|user)(?:\/|$)/;

export default function PageTracker() {
  const path = usePathname();

  useEffect(() => {
    if (!path || PRIVATE_SECTIONS.test(path)) return;

    let stop: (() => void) | undefined;
    const sync = () => {
      let allowed = false;
      try {
        allowed = localStorage.getItem(ANALYTICS_CHOICE_KEY) === "allow";
      } catch {}
      if (allowed && !stop) stop = startTracking(path);
      if (!allowed && stop) {
        stop();
        stop = undefined;
      }
    };

    sync();
    window.addEventListener(ANALYTICS_CHOICE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(ANALYTICS_CHOICE_EVENT, sync);
      window.removeEventListener("storage", sync);
      stop?.();
    };
  }, [path]);

  return null;
}
