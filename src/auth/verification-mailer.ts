import nodemailer from 'nodemailer';
import { universityEmail } from '../shared/validation.js';
import type { SmtpConfig } from '../config/env.js';
import { verificationCodeLifetimeSeconds } from './verification-code.js';

export function createVerificationMailer(config: SmtpConfig) {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    auth: config.auth,
    secure: config.secure,
    requireTLS: config.requireTls,
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
  });

  return {
    async sendVerificationCode(email: string, code: string): Promise<void> {
      const to = universityEmail.parse(email);
      const lifetimeMinutes = verificationCodeLifetimeSeconds / 60;
      await transport.sendMail({
        from: config.from,
        to,
        subject: 'Verify your DIU Connect email',
        text: [
          `Your DIU Connect verification code is ${code}.`,
          `This code expires in ${lifetimeMinutes} minutes.`,
          'If you did not request this code, you can ignore this email.',
        ].join('\n\n'),
      });
    },
  };
}
