import { notFound } from 'next/navigation'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { createClient, getAuthUser } from '@/lib/supabase/server'
import {
    evaluateAal2Requirement,
    resolveAdminRolePermission,
    resolvePlatformAdminAccess,
    type AdminPermission,
    type DbPlatformAdminRecord,
    type PlatformAdminRole,
} from './admin-rbac'
import { isMissingRelationError } from './admin-query-helpers'
import { isPlatformAdminEmail } from './platform-admin'

export interface VerifiedPlatformAdmin {
    userId: string
    email: string
    role: PlatformAdminRole
    requireAal2: boolean
    aal: string | null
    source: 'env' | 'db'
}

export interface PlatformAdminActionContext extends VerifiedPlatformAdmin {
    serviceSupabase: SupabaseClient
}

export interface RequirePlatformAdminOptions {
    requireStepUp?: boolean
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

function isPlatformAdminRole(value: unknown): value is PlatformAdminRole {
    return value === 'super_admin' || value === 'billing_desk' || value === 'support'
}

async function readAuthenticatorAssuranceLevel(): Promise<string | null> {
    try {
        const supabase = await createClient()
        const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        if (error || !data?.currentLevel) {
            return null
        }
        return data.currentLevel
    } catch {
        return null
    }
}

export async function getVerifiedPlatformAdmin(): Promise<VerifiedPlatformAdmin | null> {
    const user = await getAuthUser()
    if (!user || !user.email || !user.email_confirmed_at) {
        return null
    }

    const normalizedEmail = user.email.trim().toLowerCase()
    const isEnvAllowlisted = isPlatformAdminEmail(normalizedEmail, process.env.PLATFORM_ADMIN_EMAILS)

    let dbRecord: DbPlatformAdminRecord | null = null
    const serviceSupabase = getAdminServiceSupabaseClient()
    if (serviceSupabase) {
        try {
            const { data, error } = await serviceSupabase
                .from('platform_admins')
                .select('role, require_aal2, is_active')
                .eq('email', normalizedEmail)
                .maybeSingle()

            if (!error && data && isPlatformAdminRole(data.role)) {
                dbRecord = {
                    role: data.role,
                    requireAal2: data.require_aal2 === true,
                    isActive: data.is_active === true,
                }
            } else if (error && !isMissingRelationError(error)) {
                console.error(
                    JSON.stringify({
                        level: 'error',
                        event: 'platform_admin_lookup_failed',
                        code: error.code ?? null,
                    }),
                )
            }
        } catch {
            // Leave dbRecord null: env-allowlisted bootstrap admins remain allowed, DB-only fail closed.
        }
    }

    const access = resolvePlatformAdminAccess({ isEnvAllowlisted, dbRecord })
    if (!access.allowed) {
        return null
    }

    const aal = await readAuthenticatorAssuranceLevel()

    return {
        userId: user.id,
        email: normalizedEmail,
        role: access.role,
        requireAal2: access.requireAal2,
        aal,
        source: access.source,
    }
}

export async function requirePlatformAdminPage(
    permission?: AdminPermission,
    options?: RequirePlatformAdminOptions,
): Promise<VerifiedPlatformAdmin> {
    const admin = await getVerifiedPlatformAdmin()
    if (!admin) {
        notFound()
    }
    if (permission && !resolveAdminRolePermission(admin.role, permission)) {
        notFound()
    }
    const aalCheck = evaluateAal2Requirement({
        requireAal2: admin.requireAal2 || Boolean(options?.requireStepUp),
        aal: admin.aal,
        isDestructive: Boolean(options?.requireStepUp),
    })
    if (!aalCheck.ok) {
        notFound()
    }
    return admin
}

export async function requirePlatformAdminAction(
    permission?: AdminPermission,
    options?: RequirePlatformAdminOptions,
): Promise<{ ok: true; context: PlatformAdminActionContext } | { ok: false; error: string }> {
    const admin = await getVerifiedPlatformAdmin()
    if (!admin) {
        return { ok: false, error: 'Unauthorized' }
    }
    if (permission && !resolveAdminRolePermission(admin.role, permission)) {
        return { ok: false, error: 'Insufficient operator permissions for this action.' }
    }
    const aalCheck = evaluateAal2Requirement({
        requireAal2: admin.requireAal2 || Boolean(options?.requireStepUp),
        aal: admin.aal,
        isDestructive: Boolean(options?.requireStepUp),
    })
    if (!aalCheck.ok) {
        return { ok: false, error: aalCheck.error }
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
