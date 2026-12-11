"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import ChatLaunchButton from "./ChatLaunchButton";

const ChatWidget = dynamic(() => import("./ChatWidget"), {
  ssr: false,
  loading: () => <ChatLaunchButton loading />,
});

export default function ChatLauncher() {
  const [activated, setActivated] = useState(false);

  return activated
    ? <ChatWidget initialOpen />
    : <ChatLaunchButton onClick={() => setActivated(true)} />;
}
