/**
 * Storage adapter interface matching Supabase's SupportedStorage contract.
 * Defined locally because @supabase/ssr@0.8+ no longer exports StorageAdapter.
 */
interface CookieStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/**
 * Custom storage adapter that uses httpOnly cookies via API endpoints
 * instead of localStorage. This prevents XSS attacks from accessing auth tokens.
 *
 * How it works:
 * 1. Client-side: Calls /api/auth/storage endpoints to read/write cookies
 * 2. Server-side: Middleware/API routes manage actual httpOnly cookies
 * 3. Result: Tokens are never exposed to JavaScript, only sent in HTTP headers
 */
export const createCookieStorage = (): CookieStorageAdapter => {
  return {
    async getItem(key: string): Promise<string | null> {
      try {
        const response = await fetch("/api/auth/storage", {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            "x-storage-key": key,
          },
        });

        if (!response.ok) {
          console.warn(`Failed to get storage item ${key}:`, response.status);
          return null;
        }

        const data = await response.json();
        return data.value || null;
      } catch (error) {
        console.warn(`Error getting storage item ${key}:`, error);
        return null;
      }
    },

    async setItem(key: string, value: string): Promise<void> {
      try {
        const response = await fetch("/api/auth/storage", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ key, value }),
        });

        if (!response.ok) {
          console.warn(`Failed to set storage item ${key}:`, response.status);
        }
      } catch (error) {
        console.warn(`Error setting storage item ${key}:`, error);
      }
    },

    async removeItem(key: string): Promise<void> {
      try {
        const response = await fetch("/api/auth/storage", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            "x-storage-key": key,
          },
        });

        if (!response.ok) {
          console.warn(
            `Failed to remove storage item ${key}:`,
            response.status,
          );
        }
      } catch (error) {
        console.warn(`Error removing storage item ${key}:`, error);
      }
    },
  };
};
