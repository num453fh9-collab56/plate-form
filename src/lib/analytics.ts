"use client";

import { getSupabase } from "./supabase";

export const ANALYTICS_CHOICE_KEY = "hirelyx-analytics-consent";
export const ANALYTICS_CHOICE_EVENT = "hirelyx:analytics-consent";
export const ANALYTICS_VISITOR_KEY = "wv_visitor_id";
const HEARTBEAT_MS = 30_000;

function getVisitorId(): string {
  try {
    let id = localStorage.getItem(ANALYTICS_VISITOR_KEY);
    if (id) return id;
    id = crypto.randomUUID();
    localStorage.setItem(ANALYTICS_VISITOR_KEY, id);
    return id;
  } catch {
    return `anon_${Date.now().toString(36)}`;
  }
}

function detectDevice(): string {
  const ua = navigator.userAgent;
  if (/tablet|ipad|playbook|silk/i.test(ua)) return "Tablet";
  if (/mobile|iphone|ipod|android.*mobile|opera m(ob|in)i/i.test(ua)) return "Mobile";
  return "Desktop";
}

function detectBrowser(): string {
  const ua = navigator.userAgent;
  if (ua.includes("Firefox/")) return "Firefox";
  if (ua.includes("Edg/")) return "Edge";
  if (ua.includes("OPR/") || ua.includes("Opera/")) return "Opera";
  if (ua.includes("Chrome/") && !ua.includes("Edg/")) return "Chrome";
  if (ua.includes("Safari/") && !ua.includes("Chrome/")) return "Safari";
  return "Other";
}

function reportTrackingError(error: { code: string } | null) {
  if (error) console.warn("Analytics write failed", error.code);
}

export function startTracking(path: string) {
  const client = getSupabase();
  if (!client) return;

  const visitorId = getVisitorId();
  const device = detectDevice();
  const browser = detectBrowser();
  const country = TZ_MAP[Intl.DateTimeFormat().resolvedOptions().timeZone] ?? null;
  const referrer = document.referrer ? new URL(document.referrer).origin : null;

  const recordView = async () => {
    const { error } = await client.from("page_views").insert({
      visitor_id: visitorId, path, referrer, device, browser, country,
    });
    reportTrackingError(error);
  };

  const heartbeat = async () => {
    if (document.visibilityState !== "visible") return;
    const { error } = await client.from("active_sessions").upsert(
      { id: visitorId, last_seen: new Date().toISOString(), path, device, country },
      { onConflict: "id" },
    );
    reportTrackingError(error);
  };

  void recordView();
  void heartbeat();
  const timer = window.setInterval(() => { void heartbeat(); }, HEARTBEAT_MS);
  document.addEventListener("visibilitychange", heartbeat);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", heartbeat);
  };
}

const TZ_MAP: Record<string, string> = {
  "Asia/Karachi": "Pakistan",
  "Asia/Dubai": "UAE",
  "Asia/Riyadh": "Saudi Arabia",
  "Asia/Kolkata": "India",
  "Asia/Calcutta": "India",
  "Europe/London": "UK",
  "America/New_York": "USA",
  "America/Chicago": "USA",
  "America/Denver": "USA",
  "America/Los_Angeles": "USA",
  "America/Toronto": "Canada",
  "America/Vancouver": "Canada",
  "Europe/Berlin": "Germany",
  "Europe/Paris": "France",
  "Europe/Istanbul": "Turkey",
  "Asia/Shanghai": "China",
  "Asia/Tokyo": "Japan",
  "Asia/Seoul": "South Korea",
  "Asia/Singapore": "Singapore",
  "Asia/Dhaka": "Bangladesh",
  "Asia/Kabul": "Afghanistan",
  "Asia/Tehran": "Iran",
  "Asia/Baghdad": "Iraq",
  "Asia/Kuwait": "Kuwait",
  "Asia/Muscat": "Oman",
  "Asia/Qatar": "Qatar",
  "Asia/Bahrain": "Bahrain",
  "Africa/Cairo": "Egypt",
  "Africa/Lagos": "Nigeria",
  "Africa/Nairobi": "Kenya",
  "Australia/Sydney": "Australia",
  "Australia/Melbourne": "Australia",
  "Pacific/Auckland": "New Zealand",
  "Europe/Rome": "Italy",
  "Europe/Madrid": "Spain",
  "Europe/Amsterdam": "Netherlands",
  "Europe/Stockholm": "Sweden",
  "Europe/Oslo": "Norway",
  "Asia/Manila": "Philippines",
  "Asia/Jakarta": "Indonesia",
  "Asia/Kuala_Lumpur": "Malaysia",
};

/* ── Types ── */

export interface AnalyticsSummary {
  online_now: number;
  online_logged_in: number;
  today: number;
  yesterday: number;
  this_week: number;
  this_month: number;
  total_views_today: number;
  total_views_month: number;
  total_all_time: number;
}

export interface TopPage { path: string; views: number; visitors: number }
export interface HourlyData { hour: number; views: number }
export interface DailyData { day: string; visitors: number; views: number }
export interface DeviceData { device: string; views: number }
export interface BrowserData { browser: string; views: number }
export interface CountryData { country: string; views: number; visitors: number }
export interface ReferrerData { source: string; views: number }
export interface LiveVisitor { id: string; path: string; device: string; country: string; last_seen: string; logged_in: boolean }

export async function fetchAnalytics(): Promise<AnalyticsSummary | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("get_analytics_summary");
  if (error || !data) return null;
  return data as AnalyticsSummary;
}

export async function fetchTopPages(): Promise<TopPage[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("get_top_pages");
  return (data ?? []) as TopPage[];
}

export async function fetchHourlyTraffic(): Promise<HourlyData[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("get_hourly_traffic");
  return (data ?? []) as HourlyData[];
}

export async function fetchDailyVisitors(): Promise<DailyData[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("get_daily_visitors");
  return (data ?? []) as DailyData[];
}

export async function fetchDeviceStats(): Promise<DeviceData[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("get_device_stats");
  return (data ?? []) as DeviceData[];
}

export async function fetchBrowserStats(): Promise<BrowserData[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("get_browser_stats");
  return (data ?? []) as BrowserData[];
}

export async function fetchCountryStats(): Promise<CountryData[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("get_country_stats");
  return (data ?? []) as CountryData[];
}

export async function fetchReferrerStats(): Promise<ReferrerData[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("get_referrer_stats");
  return (data ?? []) as ReferrerData[];
}

export async function fetchLiveVisitors(): Promise<LiveVisitor[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("get_live_visitors");
  return (data ?? []) as LiveVisitor[];
}
