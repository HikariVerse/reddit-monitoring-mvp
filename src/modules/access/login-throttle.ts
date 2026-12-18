import { createHmac } from "node:crypto";

const windowMs = 15 * 60 * 1000;
const maxAccounts = 4096;
const maxAttempts = 10;

export function createLoginThrottle(key: string) {
  const accounts = new Map<string, { expiresAt: number; attempts: number }>();
  return (email: string): number => {
    const now = Date.now();
    const digest = createHmac("sha256", key).update("login-throttle\0").update(email).digest("hex");
    const account = accounts.get(digest);
    if (account && account.expiresAt > now) {
      if (account.attempts >= maxAttempts) return Math.ceil((account.expiresAt - now) / 1000);
      account.attempts++;
      // Refresh LRU insertion order on active hits
      accounts.delete(digest);
      accounts.set(digest, account);
      return 0;
    }
    if (account) accounts.delete(digest);
    if (accounts.size >= maxAccounts) {
      // Sweep expired entries first so legitimate accounts are never globally DoS'd
      let removed = 0;
      for (const [k, entry] of accounts) {
        if (entry.expiresAt <= now) {
          accounts.delete(k);
          removed++;
          if (removed >= 64) break;
        }
      }
      // If still full with active entries, evict oldest (LRU) entry instead of blocking all logins
      if (accounts.size >= maxAccounts) {
        const oldestKey = accounts.keys().next().value;
        if (oldestKey !== undefined) accounts.delete(oldestKey);
      }
    }
    accounts.set(digest, { expiresAt: now + windowMs, attempts: 1 });
    return 0;
  };
}
