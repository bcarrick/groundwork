import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import { defineBoolean } from 'firebase-functions/params';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * App Check rollout switch. Leave it false while watching the "appCheck" field in the logs (monitoring mode), then
 * set ENFORCE_APP_CHECK=true in apps/web/functions/.env and redeploy to reject calls without a valid, unused token.
 */
export const ENFORCE_APP_CHECK = defineBoolean('ENFORCE_APP_CHECK', {
  default: false,
  description: 'Reject calls without a valid, unused Firebase App Check token.',
});

// The same people firestore.rules lets in: the owner, plus anyone with a document at access/{lowercase email}.
const OWNER_EMAIL = 'armstrongpropertycareco@gmail.com';

export interface Member {
  uid: string;
  email: string;
}

/** Signed in with a verified Google email that is on the Landscape Logics access list, and (when enforced) App Check. */
export async function requireMember(req: CallableRequest<unknown>, fn: string): Promise<Member> {
  const appCheck = !req.app ? 'missing' : req.app.alreadyConsumed ? 'replayed' : 'valid';
  if (appCheck !== 'valid') {
    // Monitoring mode logs these; enforcement turns them away.
    logger.warn('App Check token not valid', { fn, appCheck, uid: req.auth?.uid ?? null });
    if (ENFORCE_APP_CHECK.value()) {
      throw new HttpsError('unauthenticated', 'This copy of the app could not be verified (App Check).');
    }
  }
  if (!req.auth) {
    throw new HttpsError('unauthenticated', 'Sign in with Google to use this.');
  }
  const token = req.auth.token;
  if (token.email_verified !== true || typeof token.email !== 'string') {
    throw new HttpsError('permission-denied', 'This Google account has no verified email.');
  }
  const email = token.email.toLowerCase();
  if (email !== OWNER_EMAIL) {
    const entry = await getFirestore().doc(`access/${email}`).get();
    if (!entry.exists) {
      throw new HttpsError('permission-denied', 'This Google account is not on the Landscape Logics access list.');
    }
  }
  return { uid: req.auth.uid, email };
}
