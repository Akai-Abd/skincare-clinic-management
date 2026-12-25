'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient, getAuthUser } from '@/lib/supabase/server'
import {
    ACTIVE_CLINIC_COOKIE,
    getActiveClinicContext,
    requireClinicContext,
    requireClinicWriteContext,
} from '@/lib/auth/clinic-context'
import { getDefaultRouteForRole } from '@/lib/auth/permissions'
import { getSpecialtyPack, isSpecialtyKey } from '@/lib/specialties/registry'
import { logAuditEvent } from '@/lib/audit'
import { logActionError } from '@/lib/observability/action-log'
import { extractStoragePath, isSafeStoragePath } from '@/lib/storage-urls'
import { APP_BRAND, SUPPORTED_CURRENCIES } from '@/lib/brand'
import { normalizeDialCode } from '@/lib/whatsapp'

const SUPPORTED_CURRENCY_CODES = new Set<string>(SUPPORTED_CURRENCIES.map(c => c.code))

function isValidTimeZone(tz: string): boolean {
    try {
        Intl.DateTimeFormat(undefined, { timeZone: tz })
        return true
    } catch {
        return false
    }
}

function isValidLocale(locale: string): boolean {
    try {
        return Intl.getCanonicalLocales(locale).length > 0
    } catch {
        return false
    }
}

function isValidCurrency(code: string): boolean {
    return SUPPORTED_CURRENCY_CODES.has(code.toUpperCase())
}

const dialCodeSchema = z
    .string()
    .trim()
    .transform(normalizeDialCode)
    .pipe(
        z.string().regex(/^\d{1,5}$/, 'Default country dial code must be 1 to 5 digits (e.g. 91)')
    )

function formatValidationError(zodError: z.ZodError, fallback: string): string {
    const issue = zodError.issues[0]
    if (!issue) return fallback
    const field = issue.path.join('.').replaceAll('_', ' ')
    return field ? `${field}: ${issue.message}` : issue.message
}

const onboardingSchema = z.object({
    full_name: z.string().trim().min(2).max(120),
    qualifications: z.string().trim().max(200).optional(),
    license_number: z.string().trim().max(100).optional(),
    licensing_body: z.string().trim().max(150).optional(),
    clinic_name: z.string().trim().min(2).max(150),
    clinic_address: z.string().trim().max(500).optional(),
    phone: z.string().trim().max(30).optional(),
    country_code: z.string().trim().regex(/^[A-Za-z]{2,3}$/, 'Invalid country code').default(APP_BRAND.defaultCountryCode),
    timezone: z.string().trim().min(2).max(60).refine(isValidTimeZone, 'Invalid IANA timezone').default(APP_BRAND.defaultTimeZone),
    locale: z.string().trim().min(2).max(15).refine(isValidLocale, 'Invalid locale tag').default(APP_BRAND.defaultLocale),
    currency: z.string().trim().length(3).refine(isValidCurrency, 'Unsupported currency').default(APP_BRAND.defaultCurrency),
    default_dial_code: dialCodeSchema.default(APP_BRAND.defaultDialCode),
    tax_label: z.string().trim().min(1).max(20).default(APP_BRAND.defaultTaxLabel),
    tax_number: z.string().trim().max(50).optional(),
    enabled_specialties: z.array(z.string()).min(1, 'Pick at least one specialty'),
    seed_starter_data: z.boolean().default(true),
})

function slugifyClinicName(name: string): string {
    const base = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
    const suffix = crypto.randomUUID().slice(0, 6)
    return `${base || 'clinic'}-${suffix}`
}

export async function createClinicAndOnboard(rawInput: z.infer<typeof onboardingSchema>) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { success: false, error: 'Not authenticated' }

    const parsed = onboardingSchema.safeParse(rawInput)
    if (!parsed.success) {
        return { success: false, error: formatValidationError(parsed.error, 'Invalid onboarding details') }
    }

    const input = parsed.data
    const validSpecialties = input.enabled_specialties.filter(isSpecialtyKey)
    const specialties = validSpecialties.length > 0 ? validSpecialties : ['general_medicine']
    const primaryPack = getSpecialtyPack(specialties[0])

    // 1. Atomically create clinic, owner membership, and doctor profile in one DB transaction
    const { data: rpcRes, error: rpcError } = await supabase.rpc('create_clinic_and_onboard', {
        p_clinic_name: input.clinic_name,
        p_slug: slugifyClinicName(input.clinic_name),
        p_clinic_address: input.clinic_address || null,
        p_phone: input.phone || null,
        p_country_code: input.country_code.toUpperCase(),
        p_timezone: input.timezone,
        p_locale: input.locale,
        p_currency: input.currency.toUpperCase(),
        p_default_dial_code: input.default_dial_code,
        p_tax_label: input.tax_label,
        p_tax_number: input.tax_number || null,
        p_enabled_specialties: specialties,
        p_full_name: input.full_name,
        p_specialization: primaryPack.shortLabel,
        p_qualifications: input.qualifications || null,
        p_license_number: input.license_number || null,
        p_licensing_body: input.licensing_body || null,
    })

    const onboardResult = rpcRes as { success?: boolean; error?: string; clinic_id?: string } | null
    if (rpcError || !onboardResult?.success || !onboardResult.clinic_id) {
        if (rpcError) logActionError('clinic_workspace_create_failed', rpcError)
        return {
            success: false,
            error: onboardResult?.error || 'Failed to create hospital workspace',
        }
    }
    const clinic = { id: onboardResult.clinic_id, name: input.clinic_name }

    // 4. Seed starter catalog, Rx templates & consent templates
    if (input.seed_starter_data) {
        for (const key of specialties) {
            const pack = getSpecialtyPack(key)
            if (pack.defaultCatalogItems.length > 0) {
                await supabase.from('treatment_catalog').insert(
                    pack.defaultCatalogItems.map(item => ({
                        clinic_id: clinic.id,
                        doctor_id: user.id,
                        specialty_key: key,
                        name: item.name,
                        category: item.category,
                        duration_minutes: item.duration_minutes,
                        default_cost: item.default_cost,
                    }))
                )
            }
            if (pack.defaultRxTemplates.length > 0) {
                await supabase.from('prescription_templates').insert(
                    pack.defaultRxTemplates.map(tpl => ({
                        clinic_id: clinic.id,
                        doctor_id: user.id,
                        specialty_key: key,
                        template_name: tpl.template_name,
                        concern: tpl.concern,
                        skin_concern: tpl.concern,
                        medicines: tpl.medicines,
                    }))
                )
            }
            if (pack.defaultConsentTypes.length > 0) {
                await supabase.from('consent_templates').insert(
                    pack.defaultConsentTypes.map(ct => ({
                        clinic_id: clinic.id,
                        specialty_key: key,
                        form_type: ct.key,
                        title: ct.title,
                        body_template: ct.bodyTemplate.replaceAll('{{clinic_name}}', input.clinic_name),
                        is_default: true,
                    }))
                )
            }
        }
    }

    // 5. Persist active clinic cookie
    const cookieStore = await cookies()
    cookieStore.set(ACTIVE_CLINIC_COOKIE, clinic.id, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 60 * 60 * 24 * 365,
    })

    await logAuditEvent(supabase, {
        clinicId: clinic.id,
        actorUserId: user.id,
        action: 'create',
        resourceType: 'clinic',
        resourceId: clinic.id,
        metadata: { specialties: specialties.join(',') },
    })

    revalidatePath('/dashboard')
    return { success: true, clinicId: clinic.id }
}

export async function switchActiveClinic(clinicId: string) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { success: false, error: 'Not authenticated' }

    const parsedId = z.string().uuid().safeParse(clinicId)
    if (!parsedId.success) return { success: false, error: 'Invalid hospital ID' }

    const { data: membership } = await supabase
        .from('clinic_memberships')
        .select('clinic_id')
        .eq('clinic_id', parsedId.data)
        .eq('user_id', user.id)
        .eq('status', 'active')
        .maybeSingle()

    if (!membership) {
        return { success: false, error: 'You do not have access to this hospital' }
    }

    const cookieStore = await cookies()
    cookieStore.set(ACTIVE_CLINIC_COOKIE, parsedId.data, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 60 * 60 * 24 * 365,
    })

    revalidatePath('/', 'layout')
    return { success: true }
}

function isSafeLogoUrl(url: string): boolean {
    const trimmed = url.trim()
    if (!trimmed) return true
    if (trimmed.startsWith('https://')) {
        try {
            const parsed = new URL(trimmed)
            return parsed.protocol === 'https:'
        } catch {
            return false
        }
    }
    return false
}

const updateClinicSchema = z.object({
    name: z.string().trim().min(2).max(150).optional(),
    address: z.string().trim().max(500).optional(),
    phone: z.string().trim().max(30).optional(),
    timezone: z.string().trim().max(60).refine(isValidTimeZone, 'Invalid IANA timezone').optional(),
    locale: z.string().trim().max(15).refine(isValidLocale, 'Invalid locale tag').optional(),
    currency: z.string().trim().length(3).refine(isValidCurrency, 'Unsupported currency').optional(),
    default_dial_code: dialCodeSchema.optional(),
    tax_label: z.string().trim().max(20).optional(),
    tax_number: z.string().trim().max(50).optional(),
    default_tax_percent: z.coerce.number().min(0).max(50).optional(),
    enabled_specialties: z.array(z.string()).min(1).optional(),
    print_settings: z.record(z.string(), z.unknown()).optional(),
    logo_url: z
        .string()
        .max(1000)
        .refine(isSafeLogoUrl, 'Logo URL must use HTTPS')
        .optional()
        .nullable(),
})

export async function updateClinicSettings(raw: z.infer<typeof updateClinicSchema>) {
    const guard = await requireClinicWriteContext('clinic:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = updateClinicSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: formatValidationError(parsed.error, 'Invalid hospital settings') }
    }

    const updates: Record<string, unknown> = {
        ...parsed.data,
        updated_at: new Date().toISOString(),
    }
    if (parsed.data.enabled_specialties) {
        const valid = parsed.data.enabled_specialties.filter(isSpecialtyKey)
        if (valid.length === 0) return { success: false, error: 'Select at least one valid specialty' }
        updates.enabled_specialties = valid
    }

    let previousLogoUrl: string | null = null
    if (parsed.data.logo_url !== undefined) {
        const { data: existingClinic } = await guard.supabase
            .from('clinics')
            .select('logo_url')
            .eq('id', guard.ctx.clinicId)
            .maybeSingle()
        previousLogoUrl = existingClinic?.logo_url ?? null
    }

    const { error } = await guard.supabase
        .from('clinics')
        .update(updates)
        .eq('id', guard.ctx.clinicId)

    if (error) {
        logActionError('clinic_settings_update_failed', error)
        return { success: false, error: 'Failed to update hospital settings' }
    }

    if (parsed.data.logo_url !== undefined && previousLogoUrl) {
        const oldPath = extractStoragePath(previousLogoUrl, 'clinic-assets')
        const newPath = parsed.data.logo_url
            ? extractStoragePath(parsed.data.logo_url, 'clinic-assets')
            : null
        if (oldPath && oldPath !== newPath && isSafeStoragePath(oldPath, guard.ctx.userId)) {
            const { error: removeError } = await guard.supabase.storage
                .from('clinic-assets')
                .remove([oldPath])
            if (removeError) {
                logActionError('clinic_replaced_logo_remove_failed', removeError)
            }
        }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'clinic',
        resourceId: guard.ctx.clinicId,
    })

    revalidatePath('/settings')
    revalidatePath('/', 'layout')
    return { success: true }
}

export async function getActiveClinicSettings() {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) return { ok: false as const, error: guard.error }
    return {
        ok: true as const,
        clinic: guard.ctx.clinic,
    }
}

export async function getPostLoginRoute(): Promise<string> {
    const ctx = await getActiveClinicContext()
    if (!ctx) return '/onboarding'
    return getDefaultRouteForRole(ctx.role)
}
