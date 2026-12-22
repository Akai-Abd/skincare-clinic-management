'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient, getAuthUser } from '@/lib/supabase/server'
import {
    ACTIVE_CLINIC_COOKIE,
    requireClinicContext,
} from '@/lib/auth/clinic-context'
import { getSpecialtyPack, isSpecialtyKey } from '@/lib/specialties/registry'
import { logAuditEvent } from '@/lib/audit'
import { APP_BRAND } from '@/lib/brand'

const onboardingSchema = z.object({
    full_name: z.string().trim().min(2).max(120),
    qualifications: z.string().trim().max(200).optional(),
    license_number: z.string().trim().max(100).optional(),
    licensing_body: z.string().trim().max(150).optional(),
    clinic_name: z.string().trim().min(2).max(150),
    clinic_address: z.string().trim().max(500).optional(),
    phone: z.string().trim().max(30).optional(),
    country_code: z.string().trim().min(2).max(3).default(APP_BRAND.defaultCountryCode),
    timezone: z.string().trim().min(2).max(60).default(APP_BRAND.defaultTimeZone),
    locale: z.string().trim().min(2).max(15).default(APP_BRAND.defaultLocale),
    currency: z.string().trim().length(3).default(APP_BRAND.defaultCurrency),
    default_dial_code: z.string().trim().min(1).max(5).default(APP_BRAND.defaultDialCode),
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
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid onboarding details' }
    }

    const input = parsed.data
    const validSpecialties = input.enabled_specialties.filter(isSpecialtyKey)
    const specialties = validSpecialties.length > 0 ? validSpecialties : ['general_medicine']
    const primaryPack = getSpecialtyPack(specialties[0])

    // 1. Create clinic
    const { data: clinic, error: clinicError } = await supabase
        .from('clinics')
        .insert({
            name: input.clinic_name,
            slug: slugifyClinicName(input.clinic_name),
            address: input.clinic_address || null,
            phone: input.phone || null,
            email: user.email || null,
            country_code: input.country_code,
            timezone: input.timezone,
            locale: input.locale,
            currency: input.currency.toUpperCase(),
            default_dial_code: input.default_dial_code.replace(/\D/g, '') || '91',
            tax_label: input.tax_label,
            tax_number: input.tax_number || null,
            enabled_specialties: specialties,
        })
        .select('id, name')
        .single()

    if (clinicError || !clinic) {
        return { success: false, error: clinicError?.message || 'Failed to create clinic' }
    }

    // 2. Create owner membership (is_provider = true)
    const { error: memError } = await supabase.from('clinic_memberships').insert({
        clinic_id: clinic.id,
        user_id: user.id,
        role: 'clinic_owner',
        is_provider: true,
        specialty_keys: specialties,
        status: 'active',
    })

    if (memError) {
        return { success: false, error: memError.message }
    }

    // 3. Upsert doctor profile
    await supabase.from('doctors').upsert({
        id: user.id,
        email: user.email || null,
        full_name: input.full_name,
        specialization: primaryPack.shortLabel,
        primary_specialty: specialties[0],
        secondary_specialties: specialties.slice(1),
        qualifications: input.qualifications || null,
        license_number: input.license_number || null,
        licensing_body: input.licensing_body || null,
        clinic_name: input.clinic_name,
        clinic_address: input.clinic_address || '',
        phone: input.phone || null,
        default_clinic_id: clinic.id,
        updated_at: new Date().toISOString(),
    })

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
    if (!parsedId.success) return { success: false, error: 'Invalid clinic ID' }

    const { data: membership } = await supabase
        .from('clinic_memberships')
        .select('clinic_id')
        .eq('clinic_id', parsedId.data)
        .eq('user_id', user.id)
        .eq('status', 'active')
        .maybeSingle()

    if (!membership) {
        return { success: false, error: 'You do not have access to this clinic' }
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

const updateClinicSchema = z.object({
    name: z.string().trim().min(2).max(150).optional(),
    address: z.string().trim().max(500).optional(),
    phone: z.string().trim().max(30).optional(),
    timezone: z.string().trim().max(60).optional(),
    locale: z.string().trim().max(15).optional(),
    currency: z.string().trim().length(3).optional(),
    default_dial_code: z.string().trim().max(5).optional(),
    tax_label: z.string().trim().max(20).optional(),
    tax_number: z.string().trim().max(50).optional(),
    default_tax_percent: z.coerce.number().min(0).max(50).optional(),
    enabled_specialties: z.array(z.string()).min(1).optional(),
})

export async function updateClinicSettings(raw: z.infer<typeof updateClinicSchema>) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = updateClinicSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid clinic settings' }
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

    const { error } = await guard.supabase
        .from('clinics')
        .update(updates)
        .eq('id', guard.ctx.clinicId)

    if (error) return { success: false, error: error.message }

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
