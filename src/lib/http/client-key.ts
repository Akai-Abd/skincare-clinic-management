import { headers } from 'next/headers'

/** Pure header-to-rate-limit-key builder; falls back to `anon` when proxy IP headers are absent. */
export function buildClientRateLimitKeyFromHeaders(
    prefix: string,
    headerStore: Pick<Headers, 'get'>,
): string {
    const ip =
        headerStore.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        headerStore.get('x-real-ip')?.trim() ||
        'anon'
    return `${prefix}:${ip}`
}

/** Extracts the caller IP from Next.js request headers for rate limiting. */
export async function getClientRateLimitKey(prefix: string): Promise<string> {
    try {
        const h = await headers()
        return buildClientRateLimitKeyFromHeaders(prefix, h)
    } catch {
        return `${prefix}:anon`
    }
}
