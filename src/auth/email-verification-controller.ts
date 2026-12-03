import type { RequestHandler } from 'express';
import { emailVerificationInput } from '../shared/validation.js';
import type { VerifyEmail } from './email-verification-service.js';

export function createEmailVerificationHandler(verifyEmail?: VerifyEmail): RequestHandler {
  return async (request, response) => {
    const parsed = emailVerificationInput.safeParse(request.body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Verification body is invalid.';
      response.status(400).json({ error: { code: 'INVALID_VERIFICATION', message } });
      return;
    }

    if (!verifyEmail) {
      response.status(503).json({
        error: { code: 'VERIFICATION_UNAVAILABLE', message: 'Email verification is temporarily unavailable.' },
      });
      return;
    }

    try {
      const result = await verifyEmail(parsed.data);
      if (result === 'invalid') {
        response.status(400).json({
          error: { code: 'INVALID_CODE', message: 'The code or registration is invalid or expired.' },
        });
        return;
      }
      if (result === 'already_verified') {
        response.status(409).json({
          error: { code: 'EMAIL_ALREADY_VERIFIED', message: 'This email is already verified. You can sign in.' },
        });
        return;
      }
      response.status(200).json({ data: { message: 'Email verified. You can now sign in.' } });
    } catch {
      console.error('Email verification could not complete');
      response.status(503).json({
        error: {
          code: 'VERIFICATION_UNAVAILABLE',
          message: 'Email verification could not complete. Start a new registration if you still need to verify.',
        },
      });
    }
  };
}
