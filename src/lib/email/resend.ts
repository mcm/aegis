import { appendFileSync } from "fs";

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.EMAIL_FROM ?? "Aegis <noreply@aegis.local>";
const isMock = !RESEND_API_KEY || RESEND_API_KEY === "mock";

function writeMockLog(subject: string, to: string, body: string): void {
  const entry = [
    `\n--- ${new Date().toISOString()} ---`,
    `TO: ${to}`,
    `SUBJECT: ${subject}`,
    body,
    "---\n",
  ].join("\n");
  appendFileSync("/tmp/aegis-email.log", entry, "utf8");
}

export async function sendPasswordReset(to: string, resetUrl: string): Promise<void> {
  const subject = "Reset your Aegis password";
  const body = `Click the link below to reset your password (expires in 1 hour):\n\n${resetUrl}\n\nIf you did not request a password reset, ignore this email.`;
  if (isMock) {
    writeMockLog(subject, to, body);
    return;
  }
  const { Resend } = await import("resend");
  const resend = new Resend(RESEND_API_KEY);
  await resend.emails.send({ from: FROM_EMAIL, to, subject, text: body });
}

export async function sendSecurityNotification(
  to: string,
  event: string,
  details?: Record<string, string>
): Promise<void> {
  const subject = `Aegis security alert: ${event}`;
  const detailLines = details
    ? Object.entries(details).map(([k, v]) => `${k}: ${v}`).join("\n")
    : "";
  const body = `A security event occurred on your account:\n\nEvent: ${event}\n${detailLines}\n\nIf this was not you, contact your administrator immediately.`;
  if (isMock) {
    writeMockLog(subject, to, body);
    return;
  }
  const { Resend } = await import("resend");
  const resend = new Resend(RESEND_API_KEY);
  await resend.emails.send({ from: FROM_EMAIL, to, subject, text: body });
}
