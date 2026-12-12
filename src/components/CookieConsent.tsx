"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ANALYTICS_CHOICE_EVENT, ANALYTICS_CHOICE_KEY, ANALYTICS_VISITOR_KEY } from "@/lib/analytics-consent";

const OPEN_PREFERENCES = "hirelyx:open-cookie-preferences";

export function CookiePreferencesButton() {
  return <button type="button" className="btn-outline" onClick={() => window.dispatchEvent(new Event(OPEN_PREFERENCES))}>Cookie preferences</button>;
}

export default function CookieConsent() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(ANALYTICS_CHOICE_KEY)) setShow(true);
    } catch {}
    const open = () => setShow(true);
    window.addEventListener(OPEN_PREFERENCES, open);
    return () => window.removeEventListener(OPEN_PREFERENCES, open);
  }, []);

  const choose = (choice: "allow" | "deny") => {
    try {
      localStorage.setItem(ANALYTICS_CHOICE_KEY, choice);
      if (choice === "deny") localStorage.removeItem(ANALYTICS_VISITOR_KEY);
      window.dispatchEvent(new Event(ANALYTICS_CHOICE_EVENT));
    } catch {}
    setShow(false);
  };

  if (!show) return null;

  return (
    <div className="cc-bar">
      <p>
        We use browser storage for sign-in and preferences. Optional analytics helps us understand public page traffic.
        See our <Link prefetch={false} href="/privacy">Privacy Policy</Link>.
      </p>
      <div className="cc-actions">
        <button type="button" className="btn-outline cc-btn" onClick={() => choose("deny")}>Essential only</button>
        <button type="button" className="btn-primary cc-btn" onClick={() => choose("allow")}>Allow analytics</button>
      </div>

      <style>{`
        .cc-bar {
          position: fixed;
          bottom: 0;
          left: 0;
          right: 0;
          z-index: 9000;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 1.25rem;
          padding: 1rem 1.5rem;
          background: var(--surface);
          border-top: 1px solid var(--border);
          box-shadow: 0 -4px 20px rgba(0,0,0,0.06);
          animation: cc-slide 0.4s ease;
        }
        .cc-bar p {
          margin: 0;
          font-size: 0.82rem;
          color: var(--text-secondary);
          line-height: 1.5;
        }
        .cc-bar a {
          color: var(--accent);
          font-weight: 600;
          text-decoration: none;
        }
        .cc-bar a:hover {
          text-decoration: underline;
        }
        .cc-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.5rem; }
        .cc-btn {
          white-space: nowrap;
          padding: 0.5rem 1.25rem;
          font-size: 0.82rem;
          border-radius: 8px;
        }
        @keyframes cc-slide {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        @media (max-width: 600px) {
          .cc-bar {
            flex-direction: column;
            text-align: center;
            gap: 0.75rem;
            padding: 1rem;
          }
        }
      `}</style>
    </div>
  );
}
