import { Resend } from "resend";
import { logger } from "./logger";

/**
 * Trip lifecycle reminder emails (Resend).
 *
 * All sends are best-effort: every helper is wrapped so a Resend failure (or a
 * missing API key) is logged but never thrown to the caller. The in-app
 * notification must succeed even when email delivery does not.
 *
 * Configuration:
 *  - RESEND_API_KEY  — secret; when unset, email is silently skipped.
 *  - RESEND_FROM     — sender address; defaults to Resend's test sender
 *                      (`onboarding@resend.dev`) so delivery works before a
 *                      real domain is verified.
 *  - APP_BASE_URL    — public web app origin used to build trip links; falls
 *                      back to the Replit dev domain.
 */

const DEFAULT_FROM = "onboarding@resend.dev";

function getFrom(): string {
  const raw = process.env.RESEND_FROM;
  return raw && raw.trim() !== "" ? raw.trim() : DEFAULT_FROM;
}

function getAppBaseUrl(): string {
  const explicit = process.env.APP_BASE_URL;
  if (explicit && explicit.trim() !== "") {
    return explicit.trim().replace(/\/+$/, "");
  }
  const domain = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
  if (domain) return `https://${domain}`;
  return "";
}

export function getTripUrl(tripId: number): string {
  const base = getAppBaseUrl();
  return base ? `${base}/trips/${tripId}` : `/trips/${tripId}`;
}

let _client: Resend | null = null;

/**
 * Lazily build the Resend client. Returns null when RESEND_API_KEY is not
 * configured so callers can no-op gracefully.
 */
function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.trim() === "") {
    return null;
  }
  if (!_client) {
    _client = new Resend(apiKey);
  }
  return _client;
}

interface SendArgs {
  to: string;
  subject: string;
  html: string;
}

/** Send a single email, swallowing (and logging) any error. Returns ok flag. */
async function send({ to, subject, html }: SendArgs): Promise<boolean> {
  const client = getResendClient();
  if (!client) {
    logger.warn(
      { to, subject },
      "RESEND_API_KEY not set — skipping email send (in-app notification unaffected)",
    );
    return false;
  }
  try {
    const result = await client.emails.send({
      from: getFrom(),
      to,
      subject,
      html,
    });
    if (result.error) {
      logger.error({ err: result.error, to, subject }, "Resend reported an error sending email");
      return false;
    }
    logger.info({ to, subject, id: result.data?.id }, "Reminder email sent");
    return true;
  } catch (err) {
    logger.error({ err, to, subject }, "Failed to send email via Resend (non-fatal)");
    return false;
  }
}

function buttonHtml(url: string, label: string): string {
  return `<a href="${url}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;margin-top:16px">${label}</a>`;
}

function wrap(bodyLao: string, url: string, buttonLabel: string): string {
  return `<!DOCTYPE html>
<html lang="lo">
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:'Phetsarath OT','Noto Sans Lao',Arial,sans-serif;color:#0f172a">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px;border:1px solid #e2e8f0">
      <p style="font-size:15px;line-height:1.7;margin:0 0 8px">${bodyLao}</p>
      ${buttonHtml(url, buttonLabel)}
      <p style="font-size:12px;color:#64748b;margin-top:24px">${url}</p>
    </div>
  </body>
</html>`;
}

/** Trip-start reminder email (sent to owner + each participant with an email). */
export async function sendTripStartEmail(
  to: string,
  tripName: string,
  tripId: number,
): Promise<boolean> {
  const url = getTripUrl(tripId);
  return send({
    to,
    subject: `ເຕືອນ: ການເດີນທາງ ${tripName} ເລີ່ມມື້ນີ້`,
    html: wrap(
      `ການເດີນທາງ <strong>${tripName}</strong> ເລີ່ມມື້ນີ້ — ກະລຸນາບັນທຶກຄ່າໃຊ້ຈ່າຍຂອງທ່ານ.`,
      url,
      "ເປີດການເດີນທາງ",
    ),
  });
}

/** Trip-end reminder email (sent to the trip owner). */
export async function sendTripEndEmail(
  to: string,
  tripName: string,
  tripId: number,
): Promise<boolean> {
  const url = getTripUrl(tripId);
  return send({
    to,
    subject: `ເຕືອນ: ກະລຸນາເຄຍເງິນ — ${tripName}`,
    html: wrap(
      `ການເດີນທາງ <strong>${tripName}</strong> ສິ້ນສຸດແລ້ວ — ກະລຸນາເຄຍເງິນ (ສະສາງ).`,
      url,
      "ສະສາງການເດີນທາງ",
    ),
  });
}

/** Plain test email used to verify Resend delivery independently of the job. */
export async function sendTestEmail(to: string): Promise<boolean> {
  return send({
    to,
    subject: "ທົດສອບ: ລະບົບແຈ້ງເຕືອນທາງອີເມວ",
    html: wrap(
      "ນີ້ແມ່ນອີເມວທົດສອບຈາກລະບົບຈັດການຄ່າໃຊ້ຈ່າຍ. ຖ້າທ່ານໄດ້ຮັບອີເມວນີ້ ໝາຍຄວາມວ່າ Resend ເຮັດວຽກປົກກະຕິ.",
      getAppBaseUrl() || "https://resend.dev",
      "ເປີດແອັບ",
    ),
  });
}
