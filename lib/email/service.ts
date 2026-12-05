/**
 * Email Service for CampusConnect
 * Handles all email notifications using nodemailer
 */

import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { randomUUID } from 'node:crypto';
import {
  getSafeErrorCategory,
  logSafeError,
  logger,
} from '@/lib/logger';

// Email configuration from environment variables
const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
const smtpPort = parseInt(process.env.SMTP_PORT || "587", 10);
const localSmtpHosts = ["mailpit", "localhost", "127.0.0.1", "[::1]", "::1"];
const isLocalSmtp = localSmtpHosts.includes(smtpHost.toLowerCase());
const config = {
  host: smtpHost,
  port: smtpPort,
  secure: smtpPort === 465,
  requireTLS:
    smtpPort !== 465 &&
    (process.env.SMTP_REQUIRE_TLS === "true" || !isLocalSmtp),
  tls: { rejectUnauthorized: true },
  auth:
    process.env.SMTP_USER && process.env.SMTP_PASS
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  from:
    process.env.SMTP_FROM ||
    `CampusConnect <${process.env.SMTP_USER || "no-reply@localhost"}>`,
};

// Singleton transporter instance
let transporter: Transporter | null = null;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "\"":
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

export function getCanonicalAppUrl(): string {
  const appUrl = process.env.APP_URL;
  if (!appUrl) {
    throw new Error("APP_URL must be an absolute HTTP(S) URL");
  }

  let url: URL;
  try {
    url = new URL(appUrl);
  } catch {
    throw new Error("APP_URL must be an absolute HTTP(S) URL");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "" && url.pathname !== "/")
  ) {
    throw new Error("APP_URL must be a canonical HTTP(S) origin");
  }

  const isLoopback =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]";
  if (
    process.env.NODE_ENV === "production" &&
    url.protocol !== "https:" &&
    !isLoopback
  ) {
    throw new Error("APP_URL must use HTTPS in production");
  }

  return url.origin;
}

export function validateConfirmationEmailConfiguration(): void {
  getCanonicalAppUrl();

  const smtpHost = process.env.SMTP_HOST?.toLowerCase();
  if (!smtpHost) {
    throw new Error("SMTP_HOST must be configured");
  }

  if (
    !localSmtpHosts.includes(smtpHost) &&
    (!process.env.SMTP_USER || !process.env.SMTP_PASS)
  ) {
    throw new Error("SMTP_USER and SMTP_PASS are required for hosted SMTP");
  }

  const port = Number(process.env.SMTP_PORT || "587");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid TCP port");
  }
}

/**
 * Get or create email transporter
 */
function getTransporter(): Transporter {
  if (!transporter) {
    if (
      !config.auth &&
      !["mailpit", "localhost", "127.0.0.1", "[::1]", "::1"].includes(
        config.host.toLowerCase(),
      )
    ) {
      logger.warn('email.smtp_credentials_missing', {
        operation: 'create_transport',
        stage: 'configuration',
      });
    }

    transporter = nodemailer.createTransport(config);
    logger.info('email.transporter.created', {
      operation: 'create_transport',
      stage: 'configuration',
      authenticated: Boolean(config.auth),
      port: config.port,
    });
  }

  return transporter;
}

/**
 * Send a plain email
 */
export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  html?: string
): Promise<void> {
  const requestId = randomUUID();

  try {
    const transporter = getTransporter();
    await transporter.sendMail({
      from: config.from,
      to,
      subject,
      text,
      html: html || text,
    });

    logger.info('email.send.succeeded', {
      requestId,
      operation: 'send_email',
      stage: 'smtp_send',
      count: 1,
    });
  } catch (error) {
    logSafeError('email.send.failed', error, {
      requestId,
      operation: 'send_email',
      stage: 'smtp_send',
      errorCategory: getSafeErrorCategory(error),
      count: 1,
    });
    throw new Error('Failed to send email');
  }
}

/**
 * Send email confirmation link
 */
export async function sendConfirmationEmail(
  email: string,
  name: string,
  token: string
): Promise<void> {
  const appUrl = getCanonicalAppUrl();
  const confirmUrl = `${appUrl}/api/auth/confirm?token=${token}`;

  const subject = `Welcome to CampusConnect - Confirm Your Email`;

  const text = `
Hi ${name},

Welcome to CampusConnect!

Please confirm your email address by clicking the link below:

${confirmUrl}

This link will expire in 24 hours.

If you didn't sign up for CampusConnect, please ignore this email.

Best regards,
The CampusConnect Team
  `.trim();

  const html = `
<html>
  <body style="margin:0; padding:40px 20px; background:#f5f5f5; font-family:Arial, Helvetica, sans-serif; color:#111111;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
      <tr>
        <td align="center">
          <table
            role="presentation"
            width="100%"
            cellspacing="0"
            cellpadding="0"
            style="max-width:520px; background:#ffffff; border:1px solid #111111; border-collapse:collapse;"
          >
            <!-- Header -->
            <tr>
              <td style="padding:40px 40px 24px 40px; border-bottom:1px solid #111111;">
                <p
                  style="margin:0; font-size:12px; letter-spacing:4px; text-transform:uppercase; color:#555555;"
                >
                  CampusConnect
                </p>

                <h2
                  style="margin:18px 0 0; font-size:30px; line-height:1.2; font-weight:700; color:#111111;"
                >
                  Confirm your account
                </h2>
              </td>
            </tr>

            <!-- Body -->
            <tr>
              <td style="padding:40px;">
                <p
                  style="margin:0 0 28px; font-size:16px; line-height:1.7; color:#333333;"
                >
                  Thanks for signing up! Click the button below to confirm your
                  email address and activate your account.
                </p>

                <table
                  role="presentation"
                  cellspacing="0"
                  cellpadding="0"
                  style="margin:0 auto 32px;"
                >
                  <tr>
                    <td
                      align="center"
                      style="background:#111111; border:1px solid #111111;"
                    >
                      <a
                        href="${confirmUrl}"
                        style="display:inline-block; padding:14px 34px; color:#ffffff; text-decoration:none; font-size:15px; font-weight:bold; letter-spacing:0.5px;"
                      >
                        Confirm Email Address
                      </a>
                    </td>
                  </tr>
                </table>

                <div
                  style="padding:18px; border:1px solid #d9d9d9; background:#fafafa;"
                >
                  <p
                    style="margin:0; font-size:13px; line-height:1.7; color:#555555;"
                  >
                    This link expires in <strong>24 hours</strong>. If you did not
                    sign up for CampusConnect, you can safely ignore this email.
                  </p>
                </div>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td
                style="padding:24px 40px; border-top:1px solid #111111; text-align:center;"
              >
                <p
                  style="margin:0; font-size:12px; letter-spacing:2px; text-transform:uppercase; color:#777777;"
                >
                  CampusConnect
                </p>

                <p
                  style="margin:8px 0 0; font-size:12px; color:#999999;"
                >
                  Your Campus, Connected
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
  `.trim();

  await sendEmail(email, subject, text, html);
}
/**
 * Send password reset link
 */
export async function sendPasswordResetEmail(
  email: string,
  name: string,
  token: string
): Promise<void> {
  const appUrl = getCanonicalAppUrl();
  const resetUrl = `${appUrl}/api/auth/reset-password/confirm?token=${token}`;

  const subject = `CampusConnect - Reset Your Password`;

  const text = `
Hi ${name},

You requested to reset your password for your CampusConnect account.

Click the link below to reset your password:

${resetUrl}

This link will expire in 1 hour.

If you didn't request a password reset, please ignore this email and your password will remain unchanged.

Best regards,
The CampusConnect Team
  `.trim();

  const html = `
<html>
  <body style="margin:0; padding:40px 20px; background:#f5f5f5; font-family:Arial, Helvetica, sans-serif; color:#111111;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
      <tr>
        <td align="center">
          <table
            role="presentation"
            width="100%"
            cellspacing="0"
            cellpadding="0"
            style="max-width:520px; background:#ffffff; border:1px solid #111111; border-collapse:collapse;"
          >
            <!-- Header -->
            <tr>
              <td style="padding:40px 40px 24px 40px; border-bottom:1px solid #111111;">
                <p
                  style="margin:0; font-size:12px; letter-spacing:4px; text-transform:uppercase; color:#555555;"
                >
                  CampusConnect
                </p>

                <h2
                  style="margin:18px 0 0; font-size:30px; line-height:1.2; font-weight:700; color:#111111;"
                >
                  Reset your password
                </h2>
              </td>
            </tr>

            <!-- Body -->
            <tr>
              <td style="padding:40px;">
                <p
                  style="margin:0 0 28px; font-size:16px; line-height:1.7; color:#333333;"
                >
                  We received a request to reset your password. Click the button
                  below to choose a new one.
                </p>

                <table
                  role="presentation"
                  cellspacing="0"
                  cellpadding="0"
                  style="margin:0 auto 32px;"
                >
                  <tr>
                    <td
                      align="center"
                      style="background:#111111; border:1px solid #111111;"
                    >
                      <a
                        href="${resetUrl}"
                        style="display:inline-block; padding:14px 34px; color:#ffffff; text-decoration:none; font-size:15px; font-weight:bold; letter-spacing:0.5px;"
                      >
                        Reset Password
                      </a>
                    </td>
                  </tr>
                </table>

                <div
                  style="padding:18px; border:1px solid #d9d9d9; background:#fafafa;"
                >
                  <p
                    style="margin:0; font-size:13px; line-height:1.7; color:#555555;"
                  >
                    This link expires in <strong>1 hour</strong>. If you did not
                    request a password reset, you can safely ignore this email.
                  </p>
                </div>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td
                style="padding:24px 40px; border-top:1px solid #111111; text-align:center;"
              >
                <p
                  style="margin:0; font-size:12px; letter-spacing:2px; text-transform:uppercase; color:#777777;"
                >
                  CampusConnect
                </p>

                <p
                  style="margin:8px 0 0; font-size:12px; color:#999999;"
                >
                  Your Campus, Connected
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
  `.trim();

  await sendEmail(email, subject, text, html);
}
/**
 * Send welcome email after confirmation
 */
export async function sendWelcomeEmail(
  email: string,
  name: string
): Promise<void> {
  const appUrl = getCanonicalAppUrl();
  const dashboardUrl = `${appUrl}/dashboard`;
  const htmlName = escapeHtml(name);

  const subject = `Welcome to CampusConnect, ${name}!`;

  const text = `
Hi ${name},

Your email has been confirmed! Welcome to CampusConnect.

You can now:
- Browse and download study resources
- Share your own notes and materials
- Track your assignments
- Use the Lost & Found service
- Rate and review resources

Get started: ${dashboardUrl}

If you have any questions, feel free to contact us.

Best regards,
The CampusConnect Team
  `.trim();

  const html = `
<html>
  <body style="margin:0; padding:40px 20px; background:#f5f5f5; font-family:Arial, Helvetica, sans-serif; color:#111111;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
      <tr>
        <td align="center">
          <table
            role="presentation"
            width="100%"
            cellspacing="0"
            cellpadding="0"
            style="max-width:520px; background:#ffffff; border:1px solid #111111; border-collapse:collapse;"
          >
            <!-- Header -->
            <tr>
              <td style="padding:40px 40px 24px 40px; border-bottom:1px solid #111111;">
                <p
                  style="margin:0; font-size:12px; letter-spacing:4px; text-transform:uppercase; color:#555555;"
                >
                  CampusConnect
                </p>

                <h2
                  style="margin:18px 0 0; font-size:30px; line-height:1.2; font-weight:700; color:#111111;"
                >
                  🎉 Welcome aboard!
                </h2>
              </td>
            </tr>

            <!-- Body -->
            <tr>
              <td style="padding:40px;">
                <p
                  style="margin:0 0 28px; font-size:16px; line-height:1.7; color:#333333;"
                >
                  Hi ${htmlName}, your email has been confirmed! You're all set to start using CampusConnect.
                </p>

                <div style="padding:20px; border:1px solid #d9d9d9; background:#fafafa; margin-bottom:28px;">
                  <p style="margin:0 0 12px; font-weight:bold; color:#111111;">What you can do:</p>
                  <p style="margin:0 0 8px; font-size:14px; color:#333333;">✓ Browse and download study resources</p>
                  <p style="margin:0 0 8px; font-size:14px; color:#333333;">✓ Share your own notes and materials</p>
                  <p style="margin:0 0 8px; font-size:14px; color:#333333;">✓ Track your assignments</p>
                  <p style="margin:0 0 8px; font-size:14px; color:#333333;">✓ Use the Lost & Found service</p>
                  <p style="margin:0; font-size:14px; color:#333333;">✓ Rate and review resources</p>
                </div>

                <table
                  role="presentation"
                  cellspacing="0"
                  cellpadding="0"
                  style="margin:0 auto 32px;"
                >
                  <tr>
                    <td
                      align="center"
                      style="background:#111111; border:1px solid #111111;"
                    >
                      <a
                        href="${dashboardUrl}"
                        style="display:inline-block; padding:14px 34px; color:#ffffff; text-decoration:none; font-size:15px; font-weight:bold; letter-spacing:0.5px;"
                      >
                        Go to Dashboard
                      </a>
                    </td>
                  </tr>
                </table>

                <p
                  style="margin:0; font-size:14px; line-height:1.7; color:#555555; text-align:center;"
                >
                  If you have any questions or need help, don't hesitate to reach out.
                </p>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td
                style="padding:24px 40px; border-top:1px solid #111111; text-align:center;"
              >
                <p
                  style="margin:0; font-size:12px; letter-spacing:2px; text-transform:uppercase; color:#777777;"
                >
                  CampusConnect
                </p>

                <p
                  style="margin:8px 0 0; font-size:12px; color:#999999;"
                >
                  Your Campus, Connected
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
  `.trim();

  await sendEmail(email, subject, text, html);
}
