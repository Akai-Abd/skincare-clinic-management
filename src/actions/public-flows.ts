'use server'

import crypto from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { z } from 'zod'
import { ACTIVE_CLINIC_COOKIE, requireClinicContext } from '@/lib/auth/clinic-context'
import { createClient, getAuthUser } from '@/lib/supabase/server'
import { logAuditEvent } from '@/lib/audit'
import { checkRateLimit } from '@/lib/rate-limit'

function hashToken(raw: string): string {
    return crypto.createHash('sha256').update(raw).digest('hex')
}

async function getClientKey(prefix: string): Promise<string> {
    const h = await headers()
    const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'anon'
    return `${prefix}:${ip}`
}

/** Generates a single-use expiring remote consent signing link for patients. */
export async function createConsentSigningLink(consentFormId: string, ttlHours = 72) {
    const guard = await requireClinicContext('consents:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(consentFormId)
    if (!parsedId.success) return { success: false, error: 'Invalid consent form ID' }

    const parsedTtl = z.coerce.number().int().min(1).max(720).safeParse(ttlHours)
    if (!parsedTtl.success) {
        return { success: false, error: 'Link expiry must be between 1 and 720 hours' }
    }

    const rawToken = crypto.randomBytes(24).toString('base64url')
    const tokenHash = hashToken(rawToken)
    const expiresAt = new Date(Date.now() + parsedTtl.data * 60 * 60 * 1000).toISOString()

    const { error } = await guard.supabase.from('consent_signing_tokens').insert({
        clinic_id: guard.ctx.clinicId,
        consent_form_id: parsedId.data,
        token_hash: tokenHash,
        expires_at: expiresAt,
    })

    if (error) {
        console.error('Error creating consent signing token:', error)
        return { success: false, error: 'Failed to create signing link' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'invite',
        resourceType: 'consent_signing_token',
        resourceId: parsedId.data,
    })

    return {
        success: true,
        signingPath: `/consent/${rawToken}`,
        expiresAt,
    }
}

export async function getPublicConsentByToken(rawToken: string) {
    if (!rawToken || rawToken.length < 16) {
        return { valid: false, error: 'Signing link is invalid' }
    }
    const rl = await checkRateLimit(await getClientKey('consent-get'), 30, 60)
    if (!rl.allowed) return { valid: false, error: 'Too many requests. Please wait a minute.' }

    const supabase = await createClient()
    const { data, error } = await supabase.rpc('get_public_consent_by_token', {
        p_token_hash: hashToken(rawToken),
    })

    if (error || !data) {
        return { valid: false, error: 'Could not load consent form' }
    }
    return data as {
        valid: boolean
        error?: string
        title?: string
        content?: string
        form_type?: string
        clinic_name?: string
        expires_at?: string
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

export async function submitPublicConsentSignature(raw: z.infer<typeof publicSignSchema>) {
    const rl = await checkRateLimit(await getClientKey('consent-sign'), 10, 60)
    if (!rl.allowed) return { success: false, error: 'Too many requests. Please try again shortly.' }

    const parsed = publicSignSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid submission' }
    }

    const supabase = await createClient()
    const { data, error } = await supabase.rpc('submit_public_consent_by_token', {
        p_token_hash: hashToken(parsed.data.token),
        p_signed_by_name: parsed.data.signed_by_name,
        p_signature_data: parsed.data.signature_data,
    })

    if (error || !data) {
        if (error) console.error('Error submitting public consent signature:', error)
        return { success: false, error: 'Failed to submit signature' }
    }
    return data as { success: boolean; error?: string }
}

export interface PublicClinicInfo {
    id: string
    name: string
    slug: string
    logo_url: string | null
    address: string | null
    city: string | null
    timezone: string
    currency: string
    enabled_specialties: string[]
    booking_settings?: {
        enabled?: boolean
        start_time?: string
        end_time?: string
        default_slot_duration_minutes?: number
    }
    doctors: {
        id: string
        full_name: string
        specialization: string
        slot_duration_minutes: number
        working_hours?: Record<string, unknown>
    }[]
}

export async function getPublicClinicForBooking(slug: string): Promise<PublicClinicInfo | null> {
    if (!slug || slug.length < 2 || slug.length > 100) return null
    const rl = await checkRateLimit(await getClientKey('public-clinic'), 60, 60)
    if (!rl.allowed) return null

    const supabase = await createClient()
    const { data, error } = await supabase.rpc('get_public_clinic_for_booking', {
        p_slug: slug,
    })
    if (error || !data) return null
    return data as PublicClinicInfo
}

export async function getPublicBookedSlots(slug: string, doctorId: string, date: string) {
    if (!slug || !z.string().uuid().safeParse(doctorId).success || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return []
    }
    const rl = await checkRateLimit(await getClientKey('public-slots'), 60, 60)
    if (!rl.allowed) return []

    const supabase = await createClient()
    const { data, error } = await supabase.rpc('get_public_booked_slots', {
        p_slug: slug,
        p_doctor_id: doctorId,
        p_date: date,
    })
    if (error || !data) return []
    return data as { appointment_time: string; duration: number }[]
}

const publicBookingSchema = z.object({
    slug: z.string().min(2).max(100),
    doctor_id: z.string().uuid(),
    patient_name: z.string().trim().min(2).max(120),
    patient_phone: z
        .string()
        .trim()
        .min(7)
        .max(25)
        .refine(v => {
            const digits = v.replace(/\D/g, '')
            return digits.length >= 7 && digits.length <= 15
        }, { message: 'Enter a valid phone number (7–15 digits)' }),
    patient_email: z.string().trim().email().optional().or(z.literal('')),
    appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    appointment_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    duration: z.coerce.number().int().min(10).max(120).default(30),
    notes: z.string().max(500).optional(),
})

export async function createPublicBooking(raw: z.input<typeof publicBookingSchema>) {
    const rl = await checkRateLimit(await getClientKey('public-book'), 10, 60)
    if (!rl.allowed) return { success: false, error: 'Too many booking attempts. Please wait a minute.' }

    const parsed = publicBookingSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid booking details' }
    }

    const supabase = await createClient()
    const { data, error } = await supabase.rpc('create_public_booking', {
        p_slug: parsed.data.slug,
        p_doctor_id: parsed.data.doctor_id,
        p_patient_name: parsed.data.patient_name,
        p_patient_phone: parsed.data.patient_phone,
        p_patient_email: parsed.data.patient_email || null,
        p_date: parsed.data.appointment_date,
        p_time: parsed.data.appointment_time,
        p_duration: parsed.data.duration,
        p_notes: parsed.data.notes || null,
    })

    if (error || !data) {
        if (error) console.error('Error creating public booking:', error)
        return { success: false, error: 'Booking failed' }
    }
    return data as {
        success: boolean
        error?: string
        appointment_id?: string
        token_number?: number
        appointment_date?: string
        appointment_time?: string
    }
}

export async function verifyPrescriptionCode(code: string): Promise<{
    valid: boolean
    rateLimited?: boolean
    verification_code?: string
    issued_at?: string
    clinic_name?: string
    doctor_name?: string
    specialization?: string
    license_number?: string
    licensing_body?: string
}> {
    const rl = await checkRateLimit(await getClientKey('rx-verify'), 30, 60)
    if (!rl.allowed) return { valid: false, rateLimited: true }

    const supabase = await createClient()
    const { data, error } = await supabase.rpc('verify_prescription_code', {
        p_code: code.trim(),
    })
    if (error || !data) return { valid: false }
    return data as {
        valid: boolean
        verification_code?: string
        issued_at?: string
        clinic_name?: string
        doctor_name?: string
        specialization?: string
        license_number?: string
        licensing_body?: string
    }
}

export async function acceptClinicInvitation(rawToken: string) {
    const rl = await checkRateLimit(await getClientKey('invite-accept'), 15, 60)
    if (!rl.allowed) return { success: false, error: 'Too many attempts. Please wait a minute.' }

    const user = await getAuthUser()
    if (!user) return { success: false, error: 'Please sign in first to accept this invitation' }
    if (!rawToken || rawToken.length < 16 || rawToken.length > 200) {
        return { success: false, error: 'Invalid invitation link' }
    }

    const supabase = await createClient()
    const { data, error } = await supabase.rpc('accept_clinic_invitation', {
        p_token_hash: hashToken(rawToken),
    })

    if (error || !data) {
        if (error) console.error('Error accepting clinic invitation:', error)
        return { success: false, error: 'Could not accept invitation' }
    }
    const result = data as { success: boolean; error?: string; clinic_id?: string }
    if (result.success && result.clinic_id) {
        const cookieStore = await cookies()
        cookieStore.set(ACTIVE_CLINIC_COOKIE, result.clinic_id, {
            httpOnly: true,
            sameSite: 'lax',
            path: '/',
            secure: process.env.NODE_ENV === 'production',
            maxAge: 60 * 60 * 24 * 365,
        })
    }
    return result
}
