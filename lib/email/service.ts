/**
 * Email Service for CampusConnect
 * Handles all email notifications using nodemailer
 */

import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

// Email configuration from environment variables
const config = {
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT || '587', 10),
  secure: process.env.SMTP_PORT === '465', // true for 465, false for other ports
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  from: process.env.SMTP_FROM || `CampusConnect <${process.env.SMTP_USER}>`,
};

// Singleton transporter instance
let transporter: Transporter | null = null;

/**
 * Get or create email transporter
 */
function getTransporter(): Transporter {
  if (!transporter) {
    if (!config.auth.user || !config.auth.pass) {
      console.warn('⚠️  SMTP credentials not configured. Emails will not be sent.');
      console.warn('Set SMTP_USER and SMTP_PASS environment variables.');
    }

    transporter = nodemailer.createTransport(config);
    console.log(`✅ Email transporter created: ${config.auth.user}@${config.host}:${config.port}`);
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
  const transporter = getTransporter();

  try {
    const info = await transporter.sendMail({
      from: config.from,
      to,
      subject,
      text,
      html: html || text,
    });

    console.log(`✅ Email sent to ${to}: ${info.messageId}`);
  } catch (error) {
    console.error('❌ Email send failed:', error);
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
  const appUrl = process.env.APP_URL || 'http://localhost:3000';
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
  const appUrl = process.env.APP_URL || 'http://localhost:3000';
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
  const appUrl = process.env.APP_URL || 'http://localhost:3000';
  const dashboardUrl = `${appUrl}/dashboard`;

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
                  Hi ${name}, your email has been confirmed! You're all set to start using CampusConnect.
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

/**
 * Test SMTP configuration
 */
export async function testEmailConnection(): Promise<boolean> {
  const transporter = getTransporter();

  try {
    await transporter.verify();
    console.log('✅ SMTP connection verified successfully');
    return true;
  } catch (error) {
    console.error('❌ SMTP connection failed:', error);
    return false;
  }
}
