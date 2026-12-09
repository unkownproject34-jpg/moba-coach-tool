import "server-only";
// Marks sign-ups that the server itself starts (owner-created members, platform-admin organizations).
// Invite checks skip these. Set with AsyncLocalStorage, so a request can never switch it on.

import { AsyncLocalStorage } from "node:async_hooks";

const store = new AsyncLocalStorage<true>();

export function runInternalSignUp<T>(fn: () => Promise<T>): Promise<T> {
  return store.run(true, fn);
}

export function isInternalSignUp(): boolean {
  return store.getStore() === true;
}
