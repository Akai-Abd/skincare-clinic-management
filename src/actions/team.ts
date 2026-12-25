'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext, requireClinicWriteContext } from '@/lib/auth/clinic-context'
import { CLINIC_ROLES } from '@/lib/auth/permissions'
import { isSpecialtyKey } from '@/lib/specialties/registry'
import { logAuditEvent } from '@/lib/audit'
import { logActionError } from '@/lib/observability/action-log'

const inviteSchema = z.object({
    email: z.string().trim().email(),
    role: z.enum(CLINIC_ROLES).refine(r => r !== 'clinic_owner', {
        message: 'Cannot invite another hospital owner directly',
    }),
    is_provider: z.boolean().default(false),
    specialty_keys: z.array(z.string()).default([]),
})

function hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex')
}

export async function inviteTeamMember(raw: z.infer<typeof inviteSchema>) {
    const guard = await requireClinicWriteContext('staff:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = inviteSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid invitation details' }
    }

    if (
        guard.ctx.role !== 'clinic_owner' &&
        guard.ctx.userEmail &&
        parsed.data.email.toLowerCase() === guard.ctx.userEmail.toLowerCase()
    ) {
        return { success: false, error: 'Non-owners cannot invite themselves to change their role' }
    }

    const rawToken = crypto.randomBytes(24).toString('base64url')
    const tokenHash = hashToken(rawToken)
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const validSpecs = parsed.data.specialty_keys.filter(isSpecialtyKey)

    const { error } = await guard.supabase.from('clinic_invitations').insert({
        clinic_id: guard.ctx.clinicId,
        email: parsed.data.email.toLowerCase(),
        role: parsed.data.role,
        is_provider: parsed.data.is_provider || parsed.data.role === 'doctor',
        specialty_keys: validSpecs,
        token_hash: tokenHash,
        invited_by: guard.ctx.userId,
        expires_at: expiresAt,
    })

    if (error) {
        logActionError('team_invitation_create_failed', error)
        return { success: false, error: 'Failed to create invitation' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'invite',
        resourceType: 'clinic_invitation',
        metadata: { role: parsed.data.role },
    })

    revalidatePath('/team')
    return {
        success: true,
        invitePath: `/invite/${rawToken}`,
    }
}

export async function updateMemberRole(
    membershipId: string,
    role: string,
    isProvider: boolean,
    status: 'active' | 'suspended' = 'active'
) {
    const guard = await requireClinicContext('staff:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(membershipId)
    if (!parsedId.success) return { success: false, error: 'Invalid membership ID' }

    const parsedRole = z.enum(CLINIC_ROLES).safeParse(role)
    if (!parsedRole.success) return { success: false, error: 'Invalid role' }

    const parsedStatus = z.enum(['active', 'suspended']).safeParse(status)
    if (!parsedStatus.success) return { success: false, error: 'Invalid status' }

    const { data: target, error: targetError } = await guard.supabase
        .from('clinic_memberships')
        .select('id, role, status')
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (targetError || !target) return { success: false, error: 'Membership not found' }

    const isOwnerActor = guard.ctx.role === 'clinic_owner'
    if (!isOwnerActor && (target.role === 'clinic_owner' || parsedRole.data === 'clinic_owner')) {
        return { success: false, error: 'Only a hospital owner can manage owner memberships' }
    }

    if (target.role === 'clinic_owner' && target.status === 'active' && (parsedRole.data !== 'clinic_owner' || parsedStatus.data !== 'active')) {
        const { count } = await guard.supabase
            .from('clinic_memberships')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('role', 'clinic_owner')
            .eq('status', 'active')
            .neq('id', parsedId.data)
        if ((count ?? 0) === 0) {
            return { success: false, error: 'Cannot demote or suspend the last active hospital owner' }
        }
    }

    const resolvedIsProvider =
        parsedRole.data === 'doctor'
            ? true
            : parsedRole.data === 'clinic_owner'
              ? isProvider
              : false

    const { data: updated, error } = await guard.supabase
        .from('clinic_memberships')
        .update({
            role: parsedRole.data,
            is_provider: resolvedIsProvider,
            status: parsedStatus.data,
            updated_at: new Date().toISOString(),
        })
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('team_member_update_failed', error)
        return { success: false, error: 'Failed to update team member' }
    }
    if (!updated) {
        return { success: false, error: 'Membership not found or update denied' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'clinic_membership',
        resourceId: parsedId.data,
        metadata: { role: parsedRole.data, status: parsedStatus.data },
    })

    revalidatePath('/team')
    return { success: true }
}

export async function revokeInvitation(invitationId: string) {
    const guard = await requireClinicContext('staff:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(invitationId)
    if (!parsedId.success) return { success: false, error: 'Invalid invitation ID' }

    const { data: deleted, error } = await guard.supabase
        .from('clinic_invitations')
        .delete()
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('team_invitation_revoke_failed', error)
        return { success: false, error: 'Failed to revoke invitation' }
    }
    if (!deleted) {
        return { success: false, error: 'Invitation not found' }
    }

    revalidatePath('/team')
    return { success: true }
}
