/**
 * Sliding-window rate limiter for public and auth routes.
 * Uses Upstash Redis REST API in production when UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN
 * are configured; falls back cleanly to an in-memory fixed-window limiter for local/dev.
 */

export interface RateLimitResult {
    allowed: boolean
    remaining: number
    resetAtMs: number
    provider: 'upstash' | 'memory'
}

const memoryBuckets = new Map<string, { count: number; resetAtMs: number }>()

export async function checkRateLimit(
    key: string,
    limit = 20,
    windowSeconds = 60
): Promise<RateLimitResult> {
    const now = Date.now()
    const windowMs = windowSeconds * 1000
    const upstashUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
    const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN

    if (upstashUrl && upstashToken) {
        try {
            const redisKey = `rl:${key}`
            const res = await fetch(`${upstashUrl}/pipeline`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${upstashToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify([
                    ['INCR', redisKey],
                    ['EXPIRE', redisKey, windowSeconds, 'NX'],
                ]),
                cache: 'no-store',
            })

            if (res.ok) {
                const payload = (await res.json()) as Array<{ result?: number }>
                const count = Number(payload?.[0]?.result ?? 1)
                return {
                    allowed: count <= limit,
                    remaining: Math.max(0, limit - count),
                    resetAtMs: now + windowMs,
                    provider: 'upstash',
                }
            }
        } catch {
            // Fall through to in-memory limiter if Upstash is transiently unreachable
        }
    }

    const bucket = memoryBuckets.get(key)
    if (!bucket || bucket.resetAtMs <= now) {
        memoryBuckets.set(key, { count: 1, resetAtMs: now + windowMs })
        return {
            allowed: true,
            remaining: Math.max(0, limit - 1),
            resetAtMs: now + windowMs,
            provider: 'memory',
        }
    }

    bucket.count += 1
    return {
        allowed: bucket.count <= limit,
        remaining: Math.max(0, limit - bucket.count),
        resetAtMs: bucket.resetAtMs,
        provider: 'memory',
    }
}
