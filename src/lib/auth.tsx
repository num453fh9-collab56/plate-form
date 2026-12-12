"use client";

import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { createExternalStore } from "./external-store";
import { isAllowedCategory } from "./taxonomy";
import { hasStoredSupabaseSession, loadSupabase } from "./supabase-lazy";
import { usePathname } from "next/navigation";
import type { Account, AuthState, Profile, User } from "./types";
import type { TranslationKey } from "./i18n";
import { useUI } from "./ui";

const AUTH_KEY = "wv_auth_v1";
const LEGACY_USER_KEY = "wv_user";
const CLIENT_ID = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "").trim();
export const GOOGLE_CONFIGURED =
  CLIENT_ID.length > 0 && /\.apps\.googleusercontent\.com$/.test(CLIENT_ID);

export const EMPTY_PROFILE: Profile = {
  fullName: "",
  title: "",
  primaryCategory: "",
  bio: "",
  phone: "",
  country: "",
  languages: "",
  avatar: "",
  skills: [],
  skillLevels: {},
  experienceYears: "",
  weeklyHours: "",
  responseTime: "",
  socialLinks: {},
  hourlyRate: "",
  projectRate: "",
  availability: "",
  portfolio: "",
  introVideo: "",
  introVideoName: "",
  portfolioProjects: [],
  role: null,
  buyerProfile: {
    companyName: "",
    industry: "",
    teamSize: "",
    projectTypes: [],
    hiringFrequency: "",
    companyDescription: "",
    companyWebsite: "",
    companyLogo: "",
  },
  emailMasked: true,
  profilePublic: true,
  twoFactor: false,
  idVerified: false,
  paymentVerified: false,
  updatedAt: 0,
};

const EMPTY_STATE: AuthState = {
  version: 1,
  accounts: [],
  sessionId: null,
  updatedAt: 0,
};

export type AuthResult =
  | { ok: true; needsVerification?: boolean }
  | { ok: false; error: TranslationKey }
  | { ok: false; mfa: true; factorId: string };

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function uid(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `acc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/* Lightweight, non-reversible hash so passwords are never stored in plain text.
   Client-side LocalStorage cannot offer true security, but this avoids the
   worst case and keeps the structure ready for a real backend later. */
function hashPassword(password: string): string {
  const salted = `apex::${password}::v1`;
  let h1 = 0xdeadbeef ^ salted.length;
  let h2 = 0x41c6ce57 ^ salted.length;
  for (let i = 0; i < salted.length; i += 1) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

function makeProfile(partial: Partial<Profile>): Profile {
  return { ...EMPTY_PROFILE, ...partial, updatedAt: Date.now() };
}

function makeAccount(input: {
  name: string;
  email: string;
  provider: "google" | "email";
  picture?: string;
  passwordHash: string;
  profile?: Partial<Profile>;
}): Account {
  const now = Date.now();
  return {
    id: uid(),
    email: normalizeEmail(input.email),
    name: input.name.trim() || "Hirelyx user",
    picture: input.picture ?? "",
    provider: input.provider,
    passwordHash: input.passwordHash,
    profile: makeProfile(input.profile ?? {}),
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeAccount(account: Account): Account {
  return {
    ...account,
    provider: account.provider === "google" ? "google" : "email",
    picture: account.picture ?? "",
    passwordHash: account.passwordHash ?? "",
    profile: {
      ...EMPTY_PROFILE,
      ...(account.profile ?? {}),
      skills: Array.isArray(account.profile?.skills) ? account.profile.skills : [],
      skillLevels:
        account.profile?.skillLevels && typeof account.profile.skillLevels === "object"
          ? account.profile.skillLevels
          : {},
      socialLinks:
        account.profile?.socialLinks && typeof account.profile.socialLinks === "object"
          ? account.profile.socialLinks
          : {},
      portfolioProjects: Array.isArray(account.profile?.portfolioProjects)
        ? account.profile.portfolioProjects
        : [],
    },
  };
}

function readState(): AuthState {
  if (typeof window === "undefined") return EMPTY_STATE;
  try {
    const raw = window.localStorage.getItem(AUTH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AuthState;
      if (parsed && Array.isArray(parsed.accounts)) {
        return {
          version: 1,
          sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : null,
          accounts: parsed.accounts
            .filter((account): account is Account => Boolean(account))
            .map(normalizeAccount),
          updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
        };
      }
    }

    const legacy = window.localStorage.getItem(LEGACY_USER_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as User;
      if (parsed && (parsed.email || parsed.name)) {
        const account = makeAccount({
          name: parsed.name || "Hirelyx user",
          email: parsed.email || `${uid()}@apex.local`,
          provider: "google",
          picture: parsed.picture,
          passwordHash: "",
          profile: { fullName: parsed.name || "", avatar: parsed.picture || "" },
        });
        const migrated: AuthState = {
          version: 1,
          sessionId: account.id,
          accounts: [account],
          updatedAt: Date.now(),
        };
        persistState(migrated);
        return migrated;
      }
    }
  } catch {
    /* corrupted storage — start clean */
  }
  return EMPTY_STATE;
}

function persistState(state: AuthState): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(AUTH_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

const authStore = createExternalStore<AuthState>(readState, EMPTY_STATE);

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleButtonOptions {
  type?: string;
  theme?: string;
  size?: string;
  shape?: string;
  text?: string;
  logo_alignment?: string;
  width?: number;
}

interface GoogleIdApi {
  initialize(options: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    use_fedcm_for_prompt?: boolean;
    nonce?: string;
  }): void;
  renderButton(parent: HTMLElement, options: GoogleButtonOptions): void;
  prompt(): void;
  disableAutoSelect(): void;
}

interface GoogleGlobal {
  accounts: { id: GoogleIdApi };
}

function getGoogle(): GoogleGlobal | undefined {
  return (window as unknown as { google?: GoogleGlobal }).google;
}

let googleScriptPromise: Promise<GoogleIdApi> | undefined;

function loadGoogleId(): Promise<GoogleIdApi> {
  const existing = getGoogle()?.accounts?.id;
  if (existing) return Promise.resolve(existing);

  googleScriptPromise ??= new Promise<GoogleIdApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;

    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("Google Sign-In could not be loaded."));
    }

    const timeout = window.setTimeout(fail, 15_000);
    script.addEventListener("error", fail, { once: true });
    script.addEventListener("load", () => {
      const api = getGoogle()?.accounts?.id;
      if (!api) {
        fail();
        return;
      }
      window.clearTimeout(timeout);
      resolve(api);
    }, { once: true });
    document.head.append(script);
  }).catch((error) => {
    googleScriptPromise = undefined;
    throw error;
  });

  return googleScriptPromise;
}

function decodeJwt(token: string): Record<string, unknown> | null {
  try {
    const base64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      atob(base64)
        .split("")
        .map((char) => `%${`00${char.charCodeAt(0).toString(16)}`.slice(-2)}`)
        .join(""),
    );
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/* ======================= PROFILE STRENGTH (14 steps) ======================= */

export interface StrengthItem {
  key: keyof Profile;
  label: string;
  done: boolean;
}

export interface ProfileStrength {
  items: StrengthItem[];
  completed: number;
  total: number;
  percent: number;
}

export function computeProfileStrength(profile: Profile): ProfileStrength {
  const items: StrengthItem[] = [
    { key: "avatar", label: "Profile picture", done: profile.avatar.trim().length > 0 },
    { key: "fullName", label: "Full name", done: profile.fullName.trim().length >= 2 },
    { key: "phone", label: "Phone number", done: profile.phone.replace(/\D/g, "").length >= 7 },
    { key: "country", label: "Country / location", done: profile.country.trim().length >= 2 },
    { key: "title", label: "Company / role", done: profile.title.trim().length >= 2 },
  ];
  const completed = items.filter((item) => item.done).length;
  const total = items.length;
  return { items, completed, total, percent: Math.round((completed / total) * 100) };
}

interface AuthValue {
  user: User | null;
  account: Account | null;
  profile: Profile;
  strength: ProfileStrength;
  configured: boolean;
  signOut: () => void;
  promptSignIn: () => void;
  renderGoogleButton: (element: HTMLElement) => Promise<boolean>;
  setGoogleSuccessHandler: (handler: (() => void) | null) => void;
  signUpWithEmail: (input: {
    name: string;
    email: string;
    password: string;
  }) => Promise<AuthResult>;
  signInWithEmail: (input: { email: string; password: string }) => Promise<AuthResult>;
  changePassword: (input: { current: string; next: string }) => Promise<AuthResult>;
  verifyMfa: (code: string, factorId: string) => Promise<AuthResult>;
  enrollMfa: () => Promise<{ qrUri: string; secret: string; factorId: string } | null>;
  unenrollMfa: (factorId: string) => Promise<boolean>;
  mfaFactors: () => Promise<{ id: string; friendlyName: string | null; status: string }[]>;
  updateProfile: (patch: Partial<Profile>) => boolean;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const state = useSyncExternalStore(
    authStore.subscribe,
    authStore.getSnapshot,
    authStore.getServerSnapshot,
  );
  const googleSuccessRef = useRef<(() => void) | null>(null);
  /* Raw nonce for Google sign-in; Google receives its SHA-256 hash and
     Supabase checks the pair, so a stolen ID token cannot be replayed. */
  const rawNonceRef = useRef("");
  const googleInitRef = useRef<Promise<GoogleIdApi> | null>(null);
  const { toast } = useUI();

  const account = useMemo(
    () => state.accounts.find((item) => item.id === state.sessionId) ?? null,
    [state],
  );

  const user = useMemo<User | null>(
    () =>
      account
        ? {
            sub: account.id,
            name: account.profile.fullName || account.name,
            email: account.email,
            picture: account.profile.avatar || account.picture,
          }
        : null,
    [account],
  );

  const profile = account?.profile ?? EMPTY_PROFILE;
  const strength = useMemo(() => computeProfileStrength(profile), [profile]);

  const applyState = useCallback((next: AuthState) => {
    authStore.set(next);
    persistState(next);
  }, []);

  const handleCredentialResponse = useCallback(
    async (response: GoogleCredentialResponse) => {
      if (!response.credential) return;
      const claims = decodeJwt(response.credential);
      if (!claims) return;

      const supabase = await loadSupabase();
      if (supabase) {
        // Exchange the Google ID token for a real Supabase session so the
        // user can actually post gigs, order and chat (RLS needs auth.uid()).
        void supabase.auth
          .signInWithIdToken({
            provider: "google",
            token: response.credential,
            nonce: rawNonceRef.current || undefined,
          })
          .then(({ data, error }) => {
            if (error || !data.user) {
              toast(`Google sign-in failed: ${error?.message ?? "please try again"}`);
              return;
            }
            const u = data.user;
            const googleName =
              (claims.name as string) || (u.user_metadata?.full_name as string) || u.email || "Google user";
            const googlePicture = (claims.picture as string) || (u.user_metadata?.avatar_url as string) || "";
            const current = authStore.getSnapshot();
            const existing = current.accounts.find((item) => item.id === u.id);
            const base: Account = existing ?? {
              ...makeAccount({
                name: googleName,
                email: u.email || "",
                provider: "google",
                picture: googlePicture,
                passwordHash: "",
                profile: { fullName: googleName, avatar: googlePicture },
              }),
              id: u.id,
            };
            const next: Account = {
              ...base,
              provider: "google",
              name: base.name || googleName,
              picture: base.picture || googlePicture,
              profile: {
                ...base.profile,
                fullName: base.profile.fullName || googleName,
                avatar: base.profile.avatar || googlePicture,
              },
              updatedAt: Date.now(),
            };
            const isNew = !existing;
            applyState({
              ...current,
              accounts: existing
                ? current.accounts.map((item) => (item.id === u.id ? next : item))
                : [...current.accounts, next],
              sessionId: u.id,
              updatedAt: Date.now(),
            });
            if (isNew) {
              void fetch("/api/auth/welcome", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ userId: u.id, name: next.name, email: u.email }),
              });
            }
            googleSuccessRef.current?.();
          });
        return;
      }

      // No backend configured: local demo account only.

      const email = normalizeEmail(
        (claims.email as string) || `${uid()}@google.local`,
      );
      const name =
        (claims.name as string) || (claims.given_name as string) || "Google user";
      const picture = (claims.picture as string) || "";

      const current = authStore.getSnapshot();
      const existing = current.accounts.find((item) => item.email === email);
      let nextAccount: Account;

      if (existing) {
        nextAccount = {
          ...existing,
          provider: "google",
          name: existing.name || name,
          picture: existing.picture || picture,
          profile: {
            ...existing.profile,
            fullName: existing.profile.fullName || name,
            avatar: existing.profile.avatar || picture,
          },
          updatedAt: Date.now(),
        };
      } else {
        nextAccount = makeAccount({
          name,
          email,
          provider: "google",
          picture,
          passwordHash: "",
          profile: { fullName: name, avatar: picture },
        });
      }

      const accounts = existing
        ? current.accounts.map((item) => (item.id === nextAccount.id ? nextAccount : item))
        : [...current.accounts, nextAccount];

      applyState({
        ...current,
        accounts,
        sessionId: nextAccount.id,
        updatedAt: Date.now(),
      });

      googleSuccessRef.current?.();
    },
    [applyState, toast],
  );

  const initializeGoogle = useCallback(() => {
    if (!GOOGLE_CONFIGURED) return Promise.reject(new Error("Google Sign-In is not configured."));

    googleInitRef.current ??= (async () => {
      const google = await loadGoogleId();
      const raw = crypto.randomUUID() + crypto.randomUUID();
      const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
      const nonce = Array.from(new Uint8Array(buffer))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");

      rawNonceRef.current = raw;
      google.initialize({
        client_id: CLIENT_ID,
        callback: (response) => {
          void handleCredentialResponse(response).catch(() => toast("Google sign-in failed: please try again"));
        },
        auto_select: false,
        cancel_on_tap_outside: true,
        use_fedcm_for_prompt: true,
        nonce,
      });
      return google;
    })().catch((error) => {
      googleInitRef.current = null;
      throw error;
    });

    return googleInitRef.current;
  }, [handleCredentialResponse, toast]);

  const deferGuestHomeAuth = pathname === "/" && !state.sessionId;
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    let starting = false;
    const start = async () => {
      if (starting || cancelled) return;
      if (deferGuestHomeAuth && !hasStoredSupabaseSession()) return;
      starting = true;
      const supabase = await loadSupabase();
      if (!supabase || cancelled) return;
      supabase.auth.getSession().then(({ data }) => {
        if (cancelled || !data.session) return;
        const u = data.session.user;
        const isGoogle = u.app_metadata?.provider === "google";
        const emailConfirmed = !!u.email_confirmed_at;
        if (!isGoogle && !emailConfirmed) return;
        const current = authStore.getSnapshot();
        let account = current.accounts.find((a) => a.id === u.id);
        if (!account) {
          account = makeAccount({
            name: (u.user_metadata?.full_name as string) || u.email || "User",
            email: u.email || "",
            provider: isGoogle ? "google" : "email",
            passwordHash: "",
            profile: { fullName: (u.user_metadata?.full_name as string) || "" },
          });
          account = { ...account, id: u.id };
          applyState({
            ...current,
            accounts: [...current.accounts, account],
            sessionId: u.id,
            updatedAt: Date.now(),
          });
        } else {
          applyState({ ...current, sessionId: u.id, updatedAt: Date.now() });
        }
        void (async () => {
          const [{ data }, projects] = await Promise.all([
            supabase.from("profiles").select("*").eq("user_id", u.id).maybeSingle(),
            import("./portfolio").then(({ fetchMyPortfolioProjects }) => fetchMyPortfolioProjects(u.id)),
          ]);
          if (cancelled) return;
          const current2 = authStore.getSnapshot();
          const acc = current2.accounts.find((a) => a.id === u.id);
          if (!acc) return;
          const merged: Profile = {
            ...acc.profile,
            fullName: data?.full_name ?? acc.profile.fullName,
            title: data?.title ?? acc.profile.title,
            primaryCategory: data?.primary_category ?? acc.profile.primaryCategory,
            bio: data?.bio ?? acc.profile.bio,
            phone: data?.phone ?? acc.profile.phone,
            country: data?.country ?? acc.profile.country,
            languages: data?.languages ?? acc.profile.languages,
            avatar: data?.avatar ?? acc.profile.avatar,
            skills: data && Array.isArray(data.skills) ? data.skills : acc.profile.skills,
            skillLevels:
              data?.skill_levels && typeof data.skill_levels === "object"
                ? data.skill_levels
                : acc.profile.skillLevels,
            experienceYears:
              data?.experience_years != null
                ? String(data.experience_years)
                : acc.profile.experienceYears,
            weeklyHours: data?.weekly_hours ?? acc.profile.weeklyHours,
            responseTime: data?.response_time ?? acc.profile.responseTime,
            socialLinks:
              data?.social_links && typeof data.social_links === "object"
                ? data.social_links
                : acc.profile.socialLinks,
            hourlyRate:
              data?.hourly_rate != null ? String(data.hourly_rate) : acc.profile.hourlyRate,
            availability: data?.availability ?? acc.profile.availability,
            portfolio: data?.portfolio ?? acc.profile.portfolio,
            introVideo: data?.intro_video ?? acc.profile.introVideo,
            introVideoName: data?.intro_video_name ?? acc.profile.introVideoName,
            portfolioProjects:
              projects.length > 0 ? projects : acc.profile.portfolioProjects,
            role: data?.role ?? acc.profile.role ?? null,
            buyerProfile:
              data?.buyer_profile && typeof data.buyer_profile === "object"
                ? data.buyer_profile
                : acc.profile.buyerProfile ?? EMPTY_PROFILE.buyerProfile,
          };
          applyState({
            ...current2,
            accounts: current2.accounts.map((a) =>
              a.id === u.id ? { ...a, profile: merged } : a,
            ),
            updatedAt: Date.now(),
          });
        })();
      });
      const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") {
          const current = authStore.getSnapshot();
          applyState({ ...current, sessionId: null, updatedAt: Date.now() });
        } else if (session?.user) {
          const u = session.user;
          const isGoogle = u.app_metadata?.provider === "google";
          const emailConfirmed = !!u.email_confirmed_at;
          if (!isGoogle && !emailConfirmed) return;
          const current = authStore.getSnapshot();
          if (current.sessionId !== u.id) {
            const exists = current.accounts.find((a) => a.id === u.id);
            if (!exists) {
              const account = makeAccount({
                name: (u.user_metadata?.full_name as string) || u.email || "User",
                email: u.email || "",
                provider: isGoogle ? "google" : "email",
                passwordHash: "",
                profile: { fullName: (u.user_metadata?.full_name as string) || "" },
              });
              applyState({
                ...current,
                accounts: [...current.accounts, { ...account, id: u.id }],
                sessionId: u.id,
                updatedAt: Date.now(),
              });
            } else {
              applyState({ ...current, sessionId: u.id, updatedAt: Date.now() });
            }
          }
        }
      });
      unsubscribe = () => listener.subscription.unsubscribe();
    };
    const bootstrap = () => {
      void start().catch(() => { starting = false; });
    };
    bootstrap();
    window.addEventListener("storage", bootstrap);
    return () => {
      cancelled = true;
      unsubscribe?.();
      window.removeEventListener("storage", bootstrap);
    };
  }, [applyState, deferGuestHomeAuth]);

  const signOut = useCallback(() => {
    const google = getGoogle();
    if (google?.accounts.id) google.accounts.id.disableAutoSelect();
    void loadSupabase().then((supabase) => supabase?.auth.signOut()).catch(() => {});
    const current = authStore.getSnapshot();
    applyState({ ...current, sessionId: null, updatedAt: Date.now() });
  }, [applyState]);

  const promptSignIn = useCallback(() => {
    void initializeGoogle().then((google) => google.prompt()).catch(() => {
      toast("Google Sign-In is unavailable. Please try again.");
    });
  }, [initializeGoogle, toast]);

  const renderGoogleButton = useCallback(async (element: HTMLElement) => {
    try {
      const google = await initializeGoogle();
      if (!element.isConnected) return false;

      element.replaceChildren();
      const width = Math.max(200, Math.min(400, Math.round(element.clientWidth || 360)));
      google.renderButton(element, {
        type: "standard",
        theme: "outline",
        size: "large",
        shape: "rectangular",
        text: "continue_with",
        logo_alignment: "left",
        width,
      });
      return true;
    } catch {
      return false;
    }
  }, [initializeGoogle]);

  const setGoogleSuccessHandler = useCallback((handler: (() => void) | null) => {
    googleSuccessRef.current = handler;
  }, []);

  const signUpWithEmail = useCallback<AuthValue["signUpWithEmail"]>(
    async ({ name, email, password }): Promise<AuthResult> => {
      const cleanEmail = normalizeEmail(email);
      const supabase = await loadSupabase();
      if (supabase) {
        const siteOrigin =
          typeof window !== "undefined" ? window.location.origin : "";
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { full_name: name },
            emailRedirectTo: siteOrigin ? `${siteOrigin}/auth/callback` : undefined,
          },
        });
        if (error || !data.user) {
          return {
            ok: false,
            error: error?.message?.toLowerCase().includes("registered")
              ? "auth.errExists"
              : "auth.errWrongPassword",
          };
        }
        if (data.session) {
          const current = authStore.getSnapshot();
          const nextAccount = makeAccount({
            name,
            email: cleanEmail,
            provider: "email",
            passwordHash: "",
            profile: { fullName: name.trim() },
          });
          applyState({
            ...current,
            accounts: [...current.accounts, { ...nextAccount, id: data.user.id }],
            sessionId: data.user.id,
            updatedAt: Date.now(),
          });
          void supabase.from("profiles").upsert(
            { user_id: data.user.id, full_name: name.trim() },
            { onConflict: "user_id" },
          );
          void fetch("/api/auth/welcome", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: data.user.id, name: name.trim(), email: cleanEmail }),
          });
          return { ok: true, needsVerification: false };
        }
        return { ok: true, needsVerification: !data.user.email_confirmed_at };
      }
      const current = authStore.getSnapshot();
      if (current.accounts.some((item) => item.email === cleanEmail)) {
        return { ok: false, error: "auth.errExists" };
      }
      const nextAccount = makeAccount({
        name,
        email: cleanEmail,
        provider: "email",
        passwordHash: hashPassword(password),
        profile: { fullName: name.trim() },
      });
      applyState({
        ...current,
        accounts: [...current.accounts, nextAccount],
        updatedAt: Date.now(),
      });
      return { ok: true };
    },
    [applyState],
  );

  const signInWithEmail = useCallback<AuthValue["signInWithEmail"]>(
    async ({ email, password }): Promise<AuthResult> => {
      const cleanEmail = normalizeEmail(email);
      const supabase = await loadSupabase();
      if (supabase) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error || !data.user) {
          return {
            ok: false,
            error: error?.message?.toLowerCase().includes("no user")
              ? "auth.errNoAccount"
              : "auth.errWrongPassword",
          };
        }
        const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aalData?.currentLevel === "aal1" && aalData?.nextLevel === "aal2") {
          const { data: factors } = await supabase.auth.mfa.listFactors();
          const totp = factors?.totp?.find((f: { status: string }) => f.status === "verified");
          if (totp) {
            return { ok: false, mfa: true, factorId: totp.id };
          }
        }

        const current = authStore.getSnapshot();
        const existing = current.accounts.find((item) => item.id === data.user.id);
        if (existing) {
          applyState({ ...current, sessionId: existing.id, updatedAt: Date.now() });
        } else {
          const account = makeAccount({
            name: (data.user.user_metadata?.full_name as string) || cleanEmail,
            email: cleanEmail,
            provider: "email",
            passwordHash: "",
            profile: {
              fullName: (data.user.user_metadata?.full_name as string) || "",
            },
          });
          applyState({
            ...current,
            accounts: [...current.accounts, { ...account, id: data.user.id }],
            sessionId: data.user.id,
            updatedAt: Date.now(),
          });
        }
        return { ok: true };
      }
      const current = authStore.getSnapshot();
      const existing = current.accounts.find((item) => item.email === cleanEmail);
      if (!existing) return { ok: false, error: "auth.errNoAccount" };
      if (existing.provider === "google" && !existing.passwordHash) {
        return { ok: false, error: "auth.errUseGoogle" };
      }
      if (existing.passwordHash !== hashPassword(password)) {
        return { ok: false, error: "auth.errWrongPassword" };
      }
      applyState({ ...current, sessionId: existing.id, updatedAt: Date.now() });
      return { ok: true };
    },
    [applyState],
  );

  const changePassword = useCallback<AuthValue["changePassword"]>(
    async ({ current, next }): Promise<AuthResult> => {
      const supabase = await loadSupabase();
      if (supabase) {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email:
            authStore.getSnapshot().accounts.find(
              (item) => item.id === authStore.getSnapshot().sessionId,
            )?.email ?? "",
          password: current,
        });
        if (signInError) return { ok: false, error: "auth.errWrongPassword" };
        const { error } = await supabase.auth.updateUser({ password: next });
        if (error) return { ok: false, error: "auth.errWrongPassword" };
        return { ok: true };
      }
      const state = authStore.getSnapshot();
      const id = state.sessionId;
      if (!id) return { ok: false, error: "auth.errNoAccount" };
      const existing = state.accounts.find((item) => item.id === id);
      if (!existing) return { ok: false, error: "auth.errNoAccount" };
      if (existing.provider === "google" && !existing.passwordHash) {
        return { ok: false, error: "auth.errUseGoogle" };
      }
      if (existing.passwordHash !== hashPassword(current)) {
        return { ok: false, error: "auth.errWrongPassword" };
      }
      const nextAccounts = state.accounts.map((item) =>
        item.id === id
          ? { ...item, passwordHash: hashPassword(next), updatedAt: Date.now() }
          : item,
      );
      const updated = { ...state, accounts: nextAccounts, updatedAt: Date.now() };
      if (!persistState(updated)) return { ok: false, error: "video.quota" };
      authStore.set(updated);
      return { ok: true };
    },
    [],
  );

  const verifyMfa = useCallback<AuthValue["verifyMfa"]>(
    async (code, factorId): Promise<AuthResult> => {
      const supabase = await loadSupabase();
      if (!supabase) return { ok: false, error: "auth.errWrongPassword" };
      const { data: challenge, error: cErr } = await supabase.auth.mfa.challenge({ factorId });
      if (cErr || !challenge) return { ok: false, error: "auth.errWrongPassword" };
      const { error: vErr } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code,
      });
      if (vErr) return { ok: false, error: "auth.errWrongPassword" };
      const { data: { user: mfaUser } } = await supabase.auth.getUser();
      if (mfaUser) {
        const current = authStore.getSnapshot();
        const existing = current.accounts.find((item) => item.id === mfaUser.id);
        if (existing) {
          applyState({ ...current, sessionId: existing.id, updatedAt: Date.now() });
        } else {
          const account = makeAccount({
            name: (mfaUser.user_metadata?.full_name as string) || mfaUser.email || "",
            email: mfaUser.email || "",
            provider: "email",
            passwordHash: "",
            profile: { fullName: (mfaUser.user_metadata?.full_name as string) || "" },
          });
          applyState({
            ...current,
            accounts: [...current.accounts, { ...account, id: mfaUser.id }],
            sessionId: mfaUser.id,
            updatedAt: Date.now(),
          });
        }
      }
      return { ok: true };
    },
    [applyState],
  );

  const enrollMfa = useCallback<AuthValue["enrollMfa"]>(async () => {
    const supabase = await loadSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Authenticator",
    });
    if (error || !data) return null;
    return {
      qrUri: data.totp.qr_code,
      secret: data.totp.secret,
      factorId: data.id,
    };
  }, []);

  const unenrollMfa = useCallback<AuthValue["unenrollMfa"]>(async (factorId) => {
    const supabase = await loadSupabase();
    if (!supabase) return false;
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    return !error;
  }, []);

  const mfaFactors = useCallback<AuthValue["mfaFactors"]>(async () => {
    const supabase = await loadSupabase();
    if (!supabase) return [];
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error || !data) return [];
    return (data.totp ?? []).map((f: { id: string; friendly_name?: string | null; status: string }) => ({
      id: f.id,
      friendlyName: f.friendly_name ?? null,
      status: f.status,
    }));
  }, []);

  const updateProfile = useCallback<AuthValue["updateProfile"]>(
    (patch) => {
      const current = authStore.getSnapshot();
      const id = current.sessionId;
      if (!id) return false;
      const nextAccounts = current.accounts.map((item) => {
        if (item.id !== id) return item;
        const nextProfile = { ...item.profile, ...patch, updatedAt: Date.now() };
        return {
          ...item,
          name: patch.fullName !== undefined ? patch.fullName : item.name,
          profile: nextProfile,
          updatedAt: Date.now(),
        };
      });
      const next = { ...current, accounts: nextAccounts, updatedAt: Date.now() };
      authStore.set(next);
      persistState(next);
      void loadSupabase().then((supabase) => {
        const patched = nextAccounts.find((item) => item.id === id)?.profile;
        if (!supabase || !patched) return;
        const upsert = supabase.from("profiles").upsert(
          {
            user_id: id,
            full_name: patched.fullName,
            title: patched.title,
            primary_category: patched.primaryCategory,
            bio: patched.bio,
            phone: patched.phone,
            country: patched.country,
            languages: patched.languages,
            avatar: patched.avatar,
            skills: patched.skills,
            hourly_rate: Number(patched.hourlyRate) || null,
            availability: patched.availability,
            portfolio: patched.portfolio,
            intro_video: patched.introVideo,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
        /* Skill-step columns come from migration 0007. Sent as a follow-up
           call (after the row exists) so a database without that migration
           still saves every core field above — this one just fails quietly. */
        void upsert.then(async () => {
          await supabase
            .from("profiles")
            .update({
              skill_levels: patched.skillLevels,
              experience_years: Number(patched.experienceYears) || null,
              weekly_hours: patched.weeklyHours || null,
              response_time: patched.responseTime || null,
            })
            .eq("user_id", id);
          /* Migration 0008 — its own call so 0007 fields save without it. */
          await supabase
            .from("profiles")
            .update({ social_links: patched.socialLinks })
            .eq("user_id", id);
          /* Migration 0021 — role and buyer profile. */
          await supabase
            .from("profiles")
            .update({
              role: patched.role || null,
              buyer_profile: patched.buyerProfile ?? {},
            })
            .eq("user_id", id);
        });
      }).catch(() => {});
      return true;
    },
    [],
  );

  const value = useMemo<AuthValue>(
    () => ({
      user,
      account,
      profile,
      strength,
      configured: GOOGLE_CONFIGURED,
      signOut,
      promptSignIn,
      renderGoogleButton,
      setGoogleSuccessHandler,
      signUpWithEmail,
      signInWithEmail,
      changePassword,
      verifyMfa,
      enrollMfa,
      unenrollMfa,
      mfaFactors,
      updateProfile,
    }),
    [
      user,
      account,
      profile,
      strength,
      signOut,
      promptSignIn,
      renderGoogleButton,
      setGoogleSuccessHandler,
      signUpWithEmail,
      signInWithEmail,
      changePassword,
      verifyMfa,
      enrollMfa,
      unenrollMfa,
      mfaFactors,
      updateProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}

/**
 * Gate an action behind authentication: signed-out visitors are sent to the
 * signup modal, signed-in users continue straight to the action.
 */
export function useRequireAuth(): (action: () => void, mode?: "signup" | "login") => void {
  const { user } = useAuth();
  const { openAuth } = useUI();
  return useCallback(
    (action: () => void, mode: "signup" | "login" = "signup") => {
      if (!user) {
        openAuth(mode);
        return;
      }
      action();
    },
    [user, openAuth],
  );
}
