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
  const confirmUrl = `${appUrl}/auth/confirm?token=${token}`;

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
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #4F46E5; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
    .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
    .button { display: inline-block; background: #4F46E5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
    .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Welcome to CampusConnect!</h1>
    </div>
    <div class="content">
      <p>Hi ${name},</p>
      <p>Thank you for signing up for CampusConnect. Please confirm your email address to get started.</p>
      <p style="text-align: center;">
        <a href="${confirmUrl}" class="button">Confirm Email Address</a>
      </p>
      <p>Or copy and paste this link into your browser:</p>
      <p style="word-break: break-all; color: #4F46E5;">${confirmUrl}</p>
      <p><strong>This link will expire in 24 hours.</strong></p>
      <p>If you didn't sign up for CampusConnect, please ignore this email.</p>
    </div>
    <div class="footer">
      <p>&copy; ${new Date().getFullYear()} CampusConnect. All rights reserved.</p>
    </div>
  </div>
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
  const resetUrl = `${appUrl}/auth/reset-password/confirm?token=${token}`;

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
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #DC2626; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
    .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
    .button { display: inline-block; background: #DC2626; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
    .warning { background: #FEF3C7; border-left: 4px solid #F59E0B; padding: 12px; margin: 20px 0; }
    .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Password Reset Request</h1>
    </div>
    <div class="content">
      <p>Hi ${name},</p>
      <p>You requested to reset your password for your CampusConnect account.</p>
      <p style="text-align: center;">
        <a href="${resetUrl}" class="button">Reset Password</a>
      </p>
      <p>Or copy and paste this link into your browser:</p>
      <p style="word-break: break-all; color: #DC2626;">${resetUrl}</p>
      <div class="warning">
        <strong>⚠️ Security Notice:</strong> This link will expire in 1 hour.
      </div>
      <p>If you didn't request a password reset, please ignore this email. Your password will remain unchanged.</p>
    </div>
    <div class="footer">
      <p>&copy; ${new Date().getFullYear()} CampusConnect. All rights reserved.</p>
    </div>
  </div>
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
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #10B981; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
    .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
    .button { display: inline-block; background: #10B981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
    .feature-list { list-style: none; padding: 0; }
    .feature-list li { padding: 8px 0; }
    .feature-list li:before { content: "✓ "; color: #10B981; font-weight: bold; }
    .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🎉 Welcome to CampusConnect!</h1>
    </div>
    <div class="content">
      <p>Hi ${name},</p>
      <p>Your email has been confirmed! You're all set to start using CampusConnect.</p>
      <h3>What you can do:</h3>
      <ul class="feature-list">
        <li>Browse and download study resources</li>
        <li>Share your own notes and materials</li>
        <li>Track your assignments</li>
        <li>Use the Lost & Found service</li>
        <li>Rate and review resources</li>
      </ul>
      <p style="text-align: center;">
        <a href="${dashboardUrl}" class="button">Go to Dashboard</a>
      </p>
      <p>If you have any questions or need help, don't hesitate to reach out.</p>
    </div>
    <div class="footer">
      <p>&copy; ${new Date().getFullYear()} CampusConnect. All rights reserved.</p>
    </div>
  </div>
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
