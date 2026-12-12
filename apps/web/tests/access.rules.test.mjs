// Firestore rules test: the access list, per-user data and deny-by-default (run: npm run test:rules).
import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, deleteDoc, updateDoc } from 'firebase/firestore';

const PROJECT = 'demo-groundwork-rules';
let env;
const OWNER = { uid: 'owner', email: 'armstrongpropertycareco@gmail.com' };
const ADMIN = { uid: 'admin1', email: 'admin@example.com' };
const MEMBER = { uid: 'member1', email: 'member@example.com' };
const STRANGER = { uid: 'stranger1', email: 'stranger@example.com' };

before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'access', ADMIN.email), { role: 'admin', email: ADMIN.email });
    await setDoc(doc(db, 'access', MEMBER.email), { role: 'member', email: MEMBER.email });
  });
});

const as = (u, verified = true) => env.authenticatedContext(u.uid, { email: u.email, email_verified: verified }).firestore();
const signedOut = () => env.unauthenticatedContext().firestore();

test('access list: people read their own entry; only admins (and the owner) list or edit it', async () => {
  await assertSucceeds(getDoc(doc(as(MEMBER), 'access', MEMBER.email)));
  await assertSucceeds(getDoc(doc(as(STRANGER), 'access', STRANGER.email)));
  await assertFails(getDoc(doc(as(MEMBER), 'access', ADMIN.email)));
  await assertFails(getDocs(collection(as(MEMBER), 'access')));
  for (const u of [ADMIN, OWNER]) {
    await assertSucceeds(getDoc(doc(as(u), 'access', MEMBER.email)));
    await assertSucceeds(getDocs(collection(as(u), 'access')));
  }
  await assertFails(getDoc(doc(signedOut(), 'access', MEMBER.email)));
  await assertFails(getDocs(collection(signedOut(), 'access')));
  await assertFails(getDoc(doc(as(ADMIN, false), 'access', ADMIN.email)));
});

test('access list: admins add valid entries; members and strangers cannot', async () => {
  const entry = (email, role = 'member') => ({ email, role });
  for (const u of [ADMIN, OWNER]) {
    await assertSucceeds(setDoc(doc(as(u), 'access', 'new1@example.com'), entry('new1@example.com')));
    await assertSucceeds(setDoc(doc(as(u), 'access', 'new1@example.com'), entry('new1@example.com', 'admin')));
    await assertSucceeds(deleteDoc(doc(as(u), 'access', 'new1@example.com')));
  }
  const admin = as(ADMIN);
  await assertFails(setDoc(doc(admin, 'access', 'New2@example.com'), entry('New2@example.com')));
  await assertFails(setDoc(doc(admin, 'access', 'new2@example.com'), entry('new2@example.com', 'owner')));
  await assertFails(setDoc(doc(admin, 'access', 'new2@example.com'), entry('other@example.com')));
  for (const u of [MEMBER, STRANGER]) {
    await assertFails(setDoc(doc(as(u), 'access', 'new3@example.com'), entry('new3@example.com')));
    await assertFails(updateDoc(doc(as(u), 'access', MEMBER.email), { role: 'admin' }));
    await assertFails(deleteDoc(doc(as(u), 'access', ADMIN.email)));
  }
  await assertFails(setDoc(doc(signedOut(), 'access', 'new3@example.com'), entry('new3@example.com')));
  await assertFails(setDoc(doc(as(ADMIN, false), 'access', 'new4@example.com'), entry('new4@example.com')));
});

test('access list: an admin cannot remove their own entry', async () => {
  await assertFails(deleteDoc(doc(as(ADMIN), 'access', ADMIN.email)));
  await assertSucceeds(deleteDoc(doc(as(ADMIN), 'access', MEMBER.email)));
});

test('per-user data: owner, admin and member read and write only their own tree', async () => {
  for (const u of [OWNER, ADMIN, MEMBER]) {
    const db = as(u);
    await assertSucceeds(setDoc(doc(db, 'users', u.uid), { n: 1 }));
    await assertSucceeds(getDoc(doc(db, 'users', u.uid)));
    await assertSucceeds(setDoc(doc(db, 'users', u.uid, 'clients', 'c1'), { n: 1 }));
    await assertSucceeds(setDoc(doc(db, 'users', u.uid, 'projects', 'p1'), { n: 1 }));
    await assertSucceeds(setDoc(doc(db, 'users', u.uid, 'projects', 'p1', 'chunks', 'k1'), { n: 1 }));
    await assertSucceeds(getDocs(collection(db, 'users', u.uid, 'clients')));
    await assertSucceeds(deleteDoc(doc(db, 'users', u.uid, 'clients', 'c1')));
    // someone else's tree
    await assertFails(getDoc(doc(db, 'users', 'someone-else')));
    await assertFails(setDoc(doc(db, 'users', 'someone-else', 'clients', 'c1'), { n: 1 }));
  }
});

test('per-user data: strangers, unverified and signed-out accounts get nothing, even on their own uid', async () => {
  for (const db of [as(STRANGER), as(MEMBER, false), as(OWNER, false), signedOut()]) {
    await assertFails(getDoc(doc(db, 'users', MEMBER.uid)));
    await assertFails(getDoc(doc(db, 'users', STRANGER.uid)));
    await assertFails(setDoc(doc(db, 'users', STRANGER.uid), { n: 1 }));
    await assertFails(setDoc(doc(db, 'users', STRANGER.uid, 'clients', 'c1'), { n: 1 }));
    await assertFails(setDoc(doc(db, 'users', MEMBER.uid, 'projects', 'p1'), { n: 1 }));
  }
});

test('an upper-case sign-in email still matches its lower-case access entry', async () => {
  const db = env.authenticatedContext('member1', { email: 'Member@Example.com', email_verified: true }).firestore();
  await assertSucceeds(setDoc(doc(db, 'users', 'member1', 'clients', 'c1'), { n: 1 }));
  const owner = env.authenticatedContext('owner', { email: 'ArmstrongPropertyCareCo@gmail.com', email_verified: true }).firestore();
  await assertSucceeds(setDoc(doc(owner, 'users', 'owner', 'clients', 'c1'), { n: 1 }));
});

test('deny by default: unknown collections are closed to everyone, including the owner', async () => {
  for (const db of [as(OWNER), as(ADMIN), as(MEMBER), as(STRANGER), signedOut()]) {
    await assertFails(getDoc(doc(db, 'secrets', 'x')));
    await assertFails(setDoc(doc(db, 'secrets', 'x'), { n: 1 }));
    await assertFails(getDocs(collection(db, 'secrets')));
    await assertFails(setDoc(doc(db, 'users', 'owner', 'unlisted', 'x'), { n: 1 }));
    await assertFails(setDoc(doc(db, 'rateLimits', 'x'), { n: 1 }));
    await assertFails(getDoc(doc(db, 'rateLimits', 'x')));
  }
});
