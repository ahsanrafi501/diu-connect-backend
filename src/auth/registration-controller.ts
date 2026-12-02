import type { RequestHandler } from 'express';
import { registrationInput } from '../shared/validation.js';
import type { Register } from './registration-service.js';

export function createRegistrationHandler(register?: Register): RequestHandler {
  return async (request, response) => {
    const parsed = registrationInput.safeParse(request.body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Registration body is invalid.';
      response.status(400).json({
        error: { code: 'INVALID_REGISTRATION', message },
      });
      return;
    }

    if (!register) {
      response.status(503).json({
        error: { code: 'REGISTRATION_UNAVAILABLE', message: 'Registration is temporarily unavailable.' },
      });
      return;
    }

    try {
      const result = await register(parsed.data);
      if (result.status === 'cooldown') {
        response.status(429).json({
          error: { code: 'REGISTRATION_COOLDOWN', message: 'Wait before requesting another code.' },
        });
        return;
      }

      response.status(202).json({
        data: {
          message: 'If this account needs verification, a code has been sent.',
          registrationId: result.registrationId,
        },
      });
    } catch {
      console.error('Registration failed to start');
      response.status(503).json({
        error: { code: 'REGISTRATION_UNAVAILABLE', message: 'Registration is temporarily unavailable.' },
      });
    }
  };
}
