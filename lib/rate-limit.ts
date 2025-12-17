// Simple in-memory rate limiter for API routes
type RateLimitStore = Map<string, { count: number; resetAt: number }>

const rateLimitStore: RateLimitStore = new Map()

export interface RateLimitConfig {
  interval: number // Time window in milliseconds
  uniqueTokenPerInterval: number // Max requests per interval
}

export class RateLimiter {
  private config: RateLimitConfig

  constructor(config: RateLimitConfig) {
    this.config = config
  }

  async check(identifier: string, limit: number): Promise<{ success: boolean; remaining: number }> {
    const now = Date.now()
    const key = `${identifier}`

    // Clean up old entries periodically
    if (Math.random() < 0.01) {
      for (const [k, v] of rateLimitStore.entries()) {
        if (v.resetAt < now) {
          rateLimitStore.delete(k)
        }
      }
    }

    const record = rateLimitStore.get(key)

    if (!record || record.resetAt < now) {
      // Create new record
      rateLimitStore.set(key, {
        count: 1,
        resetAt: now + this.config.interval,
      })
      return { success: true, remaining: limit - 1 }
    }

    if (record.count >= limit) {
      return { success: false, remaining: 0 }
    }

    record.count++
    return { success: true, remaining: limit - record.count }
  }
}

// Default rate limiters
export const apiLimiter = new RateLimiter({
  interval: 60 * 1000, // 1 minute
  uniqueTokenPerInterval: 500,
})

export const authLimiter = new RateLimiter({
  interval: 15 * 60 * 1000, // 15 minutes
  uniqueTokenPerInterval: 100,
})
