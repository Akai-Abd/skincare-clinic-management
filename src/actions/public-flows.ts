'use server'

import crypto from 'node:crypto'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { createClient } from '@/lib/supabase/server'
import { logAuditEvent } from '@/lib/audit'

function hashToken(raw: string): string {
    return crypto.createHash('sha256').update(raw).digest('hex')
}

/** Generates a single-use expiring remote consent signing link for patients. */
export async function createConsentSigningLink(consentFormId: string, ttlHours = 72) {
    const guard = await requireClinicContext('consents:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const rawToken = crypto.randomBytes(24).toString('base64url')
    const tokenHash = hashToken(rawToken)
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString()

    const { error } = await guard.supabase.from('consent_signing_tokens').insert({
        clinic_id: guard.ctx.clinicId,
        consent_form_id: consentFormId,
        token_hash: tokenHash,
        expires_at: expiresAt,
    })

    if (error) return { success: false, error: error.message }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'invite',
        resourceType: 'consent_signing_token',
        resourceId: consentFormId,
    })

    return {
        success: true,
        signingPath: `/consent/${rawToken}`,
        expiresAt,
    }
}

const publicSignSchema = z.object({
    token: z.string().min(16).max(200),
    signed_by_name: z.string().trim().min(2).max(150),
    signature_data: z
        .string()
        .min(20)
        .max(500_000)
        .refine(
            v =>
                v.startsWith('data:image/png;base64,') ||
                v.startsWith('data:image/jpeg;base64,'),
            { message: 'Invalid signature image format' }
        ),
})

/** Note: For production unauthenticated writes, execute via a SECURITY DEFINER RPC. */
export async function submitPublicConsentSignature(raw: z.infer<typeof publicSignSchema>) {
    const parsed = publicSignSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid submission' }
    }

    const supabase = await createClient()
    const tokenHash = hashToken(parsed.data.token)

    const { data: tokenRow } = await supabase
        .from('consent_signing_tokens')
        .select('id, consent_form_id, expires_at, used_at')
        .eq('token_hash', tokenHash)
        .maybeSingle()

    if (!tokenRow) return { success: false, error: 'Signing link is invalid or unavailable' }
    if (tokenRow.used_at) return { success: false, error: 'This consent link has already been used' }
    if (new Date(tokenRow.expires_at).getTime() < Date.now()) {
        return { success: false, error: 'This consent link has expired' }
    }

    const { error: signErr } = await supabase
        .from('consent_forms')
        .update({
            status: 'signed',
            signed_at: new Date().toISOString(),
            signed_by_name: parsed.data.signed_by_name,
            signature_data: parsed.data.signature_data,
        })
        .eq('id', tokenRow.consent_form_id)
        .eq('status', 'pending')

    if (signErr) return { success: false, error: signErr.message }

    await supabase
        .from('consent_signing_tokens')
        .update({ used_at: new Date().toISOString() })
        .eq('id', tokenRow.id)

    return { success: true }
}
