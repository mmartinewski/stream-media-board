import type { RequestAuthContext } from '../services/auth.js';

declare global {
  namespace Express {
    interface Request {
      auth?: RequestAuthContext;
    }
  }
}

export {};
