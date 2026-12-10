import { createHash } from "node:crypto";
import { sendEmail } from "@/lib/email";
import { rateLimit } from "@/lib/rate-limit";
import { SUPPORT_EMAIL } from "@/lib/seo";

export const runtime = "nodejs";
export const maxDuration = 30;

const backend = process.env.NEXT_PUBLIC_API_URL || "https://hirelyx-backend.fastapicloud.dev";
const MAX_BODY_LENGTH = 32_768;
const EMAIL_FIELDS = [
  ["Name", "name"],
  ["Email", "email"],
  ["Company", "company"],
  ["Phone", "phone"],
  ["Service", "service"],
  ["Specifics", "sub_services"],
  ["Budget", "budget"],
  ["Timeline", "timeline"],
  ["Project brief", "project_brief"],
  ["Reference links", "reference_links"],
  ["Attachment names", "file_names"],
] as const;

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function fieldText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string").join("\n");
  return "";
}

export async function POST(request: Request) {
  const limited = await rateLimit(request, "project-inquiry", 3, 300);
  if (limited) return limited;

  let payload: Record<string, unknown>;
  try {
    const body = await request.text();
    if (body.length > MAX_BODY_LENGTH) {
      return Response.json({ error: "Your project brief is too large." }, { status: 413 });
    }
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Response.json({ error: "Invalid request." }, { status: 400 });
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  let upstream: Response;
  try {
    // FastAPI validates the lead and its one-time reCAPTCHA token.
    upstream = await fetch(new URL("/api/v1/leads", backend), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    console.error("[project-inquiry] Lead service request failed:", error);
    return Response.json({ error: "Could not confirm your request. Please contact us by email." }, { status: 502 });
  }

  const lead = await upstream.json().catch(() => null) as {
    id?: string | number;
    detail?: unknown;
    message?: unknown;
  } | null;
  if (!upstream.ok) {
    if (upstream.status < 400 || upstream.status >= 500) {
      console.error("[project-inquiry] Lead service returned", upstream.status);
      return Response.json({ error: "Could not confirm your request. Please contact us by email." }, { status: 502 });
    }
    const detail = lead?.detail ?? lead?.message;
    return Response.json(
      { error: typeof detail === "string" ? detail : "Please check your project details and try again." },
      { status: upstream.status },
    );
  }

  const id = lead?.id;
  if ((typeof id !== "string" && typeof id !== "number") || !id) {
    console.error("[project-inquiry] Lead service returned no lead ID");
    return Response.json({ error: "Could not confirm your request. Please contact us by email." }, { status: 502 });
  }

  const details = EMAIL_FIELDS.flatMap(([label, field]) => {
    const value = fieldText(payload[field]).trim();
    return value ? [`<p><strong>${label}:</strong><br />${escapeHtml(value).replace(/\r?\n/g, "<br />")}</p>`] : [];
  });
  const html = `<h2>New Hirelyx project inquiry</h2><p>Lead ID: ${escapeHtml(String(id))}</p>${details.join("")}`;
  const notificationSent = await sendEmail(SUPPORT_EMAIL, "[Hirelyx Contact] New project inquiry", html, {
    replyTo: fieldText(payload.email).trim(),
    idempotencyKey: "project-inquiry/" + createHash("sha256").update(String(id)).digest("hex"),
  });
  if (!notificationSent) console.error("[project-inquiry] Email notification failed for lead", id);

  return Response.json({ id, notificationSent }, { status: 201 });
}
