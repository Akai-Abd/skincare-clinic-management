'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { CLINIC_ROLES } from '@/lib/auth/permissions'
import { isSpecialtyKey } from '@/lib/specialties/registry'
import { logAuditEvent } from '@/lib/audit'

const inviteSchema = z.object({
    email: z.string().trim().email(),
    role: z.enum(CLINIC_ROLES).refine(r => r !== 'clinic_owner', {
        message: 'Cannot invite another clinic owner directly',
    }),
    is_provider: z.boolean().default(false),
    specialty_keys: z.array(z.string()).default([]),
})

function hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex')
}

export async function inviteTeamMember(raw: z.infer<typeof inviteSchema>) {
    const guard = await requireClinicContext('staff:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = inviteSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid invitation details' }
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

    if (error) return { success: false, error: error.message }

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

    const parsedRole = z.enum(CLINIC_ROLES).safeParse(role)
    if (!parsedRole.success) return { success: false, error: 'Invalid role' }

    const { error } = await guard.supabase
        .from('clinic_memberships')
        .update({
            role: parsedRole.data,
            is_provider: isProvider || parsedRole.data === 'doctor',
            status,
            updated_at: new Date().toISOString(),
        })
        .eq('id', membershipId)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) return { success: false, error: error.message }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'clinic_membership',
        resourceId: membershipId,
        metadata: { role: parsedRole.data, status },
    })

    revalidatePath('/team')
    return { success: true }
}

export async function revokeInvitation(invitationId: string) {
    const guard = await requireClinicContext('staff:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const { error } = await guard.supabase
        .from('clinic_invitations')
        .delete()
        .eq('id', invitationId)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) return { success: false, error: error.message }

    revalidatePath('/team')
    return { success: true }
}
