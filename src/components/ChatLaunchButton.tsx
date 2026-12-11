"use client";

import "./chat-launch.css";

export default function ChatLaunchButton({
  onClick,
  hasNew = false,
  loading = false,
}: {
  onClick?: () => void;
  hasNew?: boolean;
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      className="chat-fab"
      onClick={onClick}
      aria-label={loading ? "Opening chat" : "Open chat"}
      aria-busy={loading}
      disabled={loading}
    >
      {hasNew && <span className="chat-fab-dot" />}
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    </button>
  );
}
