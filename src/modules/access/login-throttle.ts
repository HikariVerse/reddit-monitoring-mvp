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
      // 1. Sweep expired entries first
      let removed = 0;
      for (const [k, entry] of accounts) {
        if (entry.expiresAt <= now) {
          accounts.delete(k);
          removed++;
          if (removed >= 64) break;
        }
      }
      // 2. Evict oldest non-locked entry (preserving actively locked brute-force accounts)
      if (accounts.size >= maxAccounts) {
        let evicted = false;
        for (const [k, entry] of accounts) {
          if (entry.attempts < maxAttempts) {
            accounts.delete(k);
            evicted = true;
            break;
          }
        }
        // 3. Only fail closed if all 4,096 slots are actively locked accounts
        if (!evicted) {
          const oldest = accounts.values().next().value;
          if (oldest && oldest.expiresAt > now) {
            return Math.ceil((oldest.expiresAt - now) / 1000);
          }
        }
      }
    }
    accounts.set(digest, { expiresAt: now + windowMs, attempts: 1 });
    return 0;
  };
}
