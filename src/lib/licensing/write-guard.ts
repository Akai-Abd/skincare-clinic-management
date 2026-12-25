import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { evaluateSubscriptionAccess, type SubscriptionStatus } from './subscription-policy.ts'

export type ClinicWriteCheckResult =
    | { allowed: true }
    | { allowed: false; state: SubscriptionStatus; error: string }

/**
 * Creates a stateless service-role Supabase client when credentials are configured.
 * Used to read `clinic_subscriptions` across all staff roles because RLS restricts
 * direct reads to `clinic_owner` / `clinic_admin`.
 */
export function getServiceRoleClient(): SupabaseClient | null {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!supabaseUrl || !serviceRoleKey) {
        return null
    }
    return createSupabaseClient(supabaseUrl, serviceRoleKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
        },
    })
}

function getReadOnlyErrorMessage(state: SubscriptionStatus): string {
    if (state === 'grace_read_only') {
        return 'Subscription is read-only (grace period active). Renew to restore writes; clinical reads and CSV exports remain enabled.'
    }
    if (state === 'suspended') {
        return 'Subscription is read-only (suspended). Contact support to restore writes; clinical reads and CSV exports remain enabled.'
    }
    return 'Subscription is read-only (expired). Renew to restore writes; clinical reads and CSV exports remain enabled.'
}

function logWriteCheckFailure(code: string | null) {
    console.error(
        JSON.stringify({
            level: 'error',
            event: 'subscription_write_check_failed',
            code,
        }),
    )
}

/**
 * Checks whether the given clinic's subscription allows write mutations.
 * Fails open on missing row or transient lookup errors so charting is never blocked.
 */
export async function checkClinicWriteAllowed(
    supabase: SupabaseClient,
    clinicId: string,
    nowIso?: string,
): Promise<ClinicWriteCheckResult> {
    try {
        const reader = getServiceRoleClient() ?? supabase
        const { data: subRow, error: subError } = await reader
            .from('clinic_subscriptions')
            .select('status, expires_at')
            .eq('clinic_id', clinicId)
            .maybeSingle()

        if (subError) {
            logWriteCheckFailure(typeof subError.code === 'string' ? subError.code : null)
            return { allowed: true }
        }

        const access = evaluateSubscriptionAccess(
            subRow
                ? {
                      status: subRow.status as SubscriptionStatus,
                      expiresAt: subRow.expires_at ? String(subRow.expires_at) : null,
                  }
                : null,
            nowIso,
        )

        if (access.canWrite) {
            return { allowed: true }
        }

        return {
            allowed: false,
            state: access.state,
            error: getReadOnlyErrorMessage(access.state),
        }
    } catch {
        logWriteCheckFailure('EXCEPTION')
        return { allowed: true }
    }
}
