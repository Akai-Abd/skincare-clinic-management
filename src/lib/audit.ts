import type { SupabaseClient } from '@supabase/supabase-js'
import { scrubPhi } from '@/lib/observability/phi-scrub'

export type AuditAction =
    | 'view'
    | 'create'
    | 'update'
    | 'delete'
    | 'export'
    | 'sign'
    | 'print'
    | 'invite'
    | 'login'
    | 'override'

export interface AuditEventInput {
    clinicId?: string | null
    actorUserId?: string | null
    action: AuditAction
    resourceType: string
    resourceId?: string | null
    metadata?: Record<string, string | number | boolean | null>
}

/**
 * Append-only compliance audit logger.
 * Never logs raw PHI contents, tokens, or secrets in metadata.
 */
export async function logAuditEvent(
    supabase: SupabaseClient,
    event: AuditEventInput
): Promise<void> {
    try {
        const { error } = await supabase.from('audit_logs').insert({
            clinic_id: event.clinicId ?? null,
            actor_user_id: event.actorUserId ?? null,
            action: event.action,
            resource_type: event.resourceType,
            resource_id: event.resourceId ?? null,
            metadata: scrubPhi(event.metadata ?? {}),
        })
        if (error) {
            console.warn(
                JSON.stringify({
                    level: 'warn',
                    event: 'audit_log_write_failed',
                    action: event.action,
                    resourceType: event.resourceType,
                    code: error.code,
                })
            )
        }
    } catch {
        console.warn(
            JSON.stringify({
                level: 'warn',
                event: 'audit_log_exception',
                action: event.action,
                resourceType: event.resourceType,
            })
        )
    }
}
