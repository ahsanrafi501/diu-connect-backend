import nodemailer from 'nodemailer';
import type { Config } from './env.js';
import type { Mailer } from '../shared/types.js';
export function createMailer(config: Config): Mailer {
  const transport = config.SMTP_HOST
    ? nodemailer.createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
        secure: config.SMTP_PORT === 465,
        requireTLS: config.NODE_ENV === 'production' && config.SMTP_PORT !== 465,
        disableFileAccess: true,
        disableUrlAccess: true,
        auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
      })
    : null;
  return {
    async sendVerification(email, code) {
      if (!transport)
        throw new Error(
          'Email delivery is not configured. Use a local SMTP test server in development.',
        );
      await transport.sendMail({
        from: config.MAIL_FROM,
        to: email,
        subject: 'Verify your DIU Connect email',
        text: `Your DIU Connect verification code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`,
      });
    },
  };
}
