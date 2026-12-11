"use client";

import { useEffect, useRef, useState } from "react";

const MOBILE_HERO_DELAY_MS = 4_000;

export function DeferredHeroVideo({ src }: { src: string }) {
  const [shouldLoad, setShouldLoad] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const mobile = window.matchMedia("(max-width: 768px)").matches;
    let timer: number | undefined;
    const schedule = () => {
      timer = window.setTimeout(() => setShouldLoad(true), mobile ? MOBILE_HERO_DELAY_MS : 0);
    };

    if (!mobile || document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });

    return () => {
      window.removeEventListener("load", schedule);
      window.clearTimeout(timer);
    };
  }, []);

  if (!shouldLoad) return null;

  return (
    <video
      className="hx-hero-video"
      src={src}
      autoPlay
      muted
      loop
      playsInline
      preload="none"
      style={{ opacity: playing ? 1 : 0 }}
      onPlaying={() => setPlaying(true)}
      onError={() => setPlaying(false)}
    />
  );
}

export function ScrollVideo({ src }: { src: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"autoplay" | "manual" | null>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;

    const load = () => {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setMode(reduceMotion ? "manual" : "autoplay");
    };

    if (typeof IntersectionObserver === "undefined") {
      const check = () => {
        const { top, bottom } = element.getBoundingClientRect();
        if (top >= window.innerHeight + 160 || bottom <= -160) return;
        window.removeEventListener("scroll", check);
        load();
      };
      window.addEventListener("scroll", check, { passive: true });
      check();
      return () => window.removeEventListener("scroll", check);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        load();
      },
      { rootMargin: "160px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="hx-reel-media" ref={container}>
      {mode && (
        <video
          src={src}
          autoPlay={mode === "autoplay"}
          controls={mode === "manual"}
          muted
          loop
          playsInline
          preload="none"
          aria-label="Hirelyx showreel"
        />
      )}
    </div>
  );
}
