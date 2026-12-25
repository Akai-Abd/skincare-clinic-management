import type { SupabaseClient } from '@supabase/supabase-js'
import { evaluateSubscriptionAccess, type SubscriptionStatus } from './subscription-policy.ts'
import { logActionErrorCode } from '../observability/action-log.ts'
import { getServiceRoleSupabaseClient } from '../supabase/service.ts'

export type ClinicWriteCheckResult =
    | { allowed: true }
    | { allowed: false; state: SubscriptionStatus; error: string }

/**
 * Re-exported cached service-role client helper for reading `clinic_subscriptions`
 * across all staff roles (RLS restricts direct reads to `clinic_owner` / `clinic_admin`).
 */
export function getServiceRoleClient(): SupabaseClient | null {
    return getServiceRoleSupabaseClient()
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
        const serviceClient = getServiceRoleClient()
        if (!serviceClient) {
            logActionErrorCode('subscription_write_check_missing_service_role', 'MISSING_SERVICE_ROLE_KEY')
        }
        const reader = serviceClient ?? supabase
        const { data: subRow, error: subError } = await reader
            .from('clinic_subscriptions')
            .select('status, expires_at')
            .eq('clinic_id', clinicId)
            .maybeSingle()

        if (subError) {
            logActionErrorCode('subscription_write_check_failed', typeof subError.code === 'string' ? subError.code : null)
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
        logActionErrorCode('subscription_write_check_failed', 'EXCEPTION')
        return { allowed: true }
    }
}
