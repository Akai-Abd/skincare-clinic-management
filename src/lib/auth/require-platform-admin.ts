import { notFound } from 'next/navigation'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { getAuthUser } from '@/lib/supabase/server'
import { isPlatformAdminEmail } from './platform-admin'

export interface VerifiedPlatformAdmin {
    userId: string
    email: string
}

export interface PlatformAdminActionContext extends VerifiedPlatformAdmin {
    serviceSupabase: SupabaseClient
}

let cachedServiceClient: SupabaseClient | null = null
let cachedServiceKeyFingerprint = ''

export function getAdminServiceSupabaseClient(): SupabaseClient | null {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!supabaseUrl || !serviceRoleKey) {
        return null
    }
    const fingerprint = `${supabaseUrl}:${serviceRoleKey.length}`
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

export async function getVerifiedPlatformAdmin(): Promise<VerifiedPlatformAdmin | null> {
    const user = await getAuthUser()
    if (
        !user ||
        !user.email ||
        !user.email_confirmed_at ||
        !isPlatformAdminEmail(user.email, process.env.PLATFORM_ADMIN_EMAILS)
    ) {
        return null
    }
    return {
        userId: user.id,
        email: user.email.trim().toLowerCase(),
    }
}

export async function requirePlatformAdminPage(): Promise<VerifiedPlatformAdmin> {
    const admin = await getVerifiedPlatformAdmin()
    if (!admin) {
        notFound()
    }
    return admin
}

export async function requirePlatformAdminAction(): Promise<
    { ok: true; context: PlatformAdminActionContext } | { ok: false; error: string }
> {
    const admin = await getVerifiedPlatformAdmin()
    if (!admin) {
        return { ok: false, error: 'Unauthorized' }
    }
    const serviceSupabase = getAdminServiceSupabaseClient()
    if (!serviceSupabase) {
        return {
            ok: false,
            error: 'Platform admin service is not configured (missing SUPABASE_SERVICE_ROLE_KEY)',
        }
    }
    return {
        ok: true,
        context: {
            ...admin,
            serviceSupabase,
        },
    }
}
