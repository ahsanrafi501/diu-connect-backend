import type { Principal, Session } from '../shared/types.js';
declare global {
  namespace Express {
    interface Request {
      principal?: Principal;
      session?: Session;
      sessionToken?: string;
    }
  }
}
export {};
