import { createHash } from 'node:crypto'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'

let cachedServiceClient: SupabaseClient | null = null
let cachedServiceKeyFingerprint = ''

/**
 * Returns a cached stateless service-role Supabase client when credentials are configured.
 * Fingerprints the URL and SHA-256 digest of the key so same-length key rotations invalidate the cache.
 */
export function getServiceRoleSupabaseClient(): SupabaseClient | null {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!supabaseUrl || !serviceRoleKey) {
        return null
    }
    const keyHash = createHash('sha256').update(serviceRoleKey, 'utf8').digest('hex')
    const fingerprint = `${supabaseUrl}:${keyHash}`
    if (!cachedServiceClient || cachedServiceKeyFingerprint !== fingerprint) {
        cachedServiceClient = createSupabaseClient(supabaseUrl, serviceRoleKey, {
            auth: {
                persistSession: false,
                autoRefreshToken: false,
            },
        })
        cachedServiceKeyFingerprint = fingerprint
    }
    return cachedServiceClient
}
