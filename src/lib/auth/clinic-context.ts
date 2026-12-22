import { cookies } from 'next/headers'
import { cache } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient, getAuthUser } from '@/lib/supabase/server'
import { APP_BRAND } from '@/lib/brand'
import {
    isClinicRole,
    resolvePermissions,
    type ClinicRole,
    type PermissionKey,
} from '@/lib/auth/permissions'

export const ACTIVE_CLINIC_COOKIE = 'dp_active_clinic_id'

export interface ActiveClinicSummary {
    id: string
    name: string
    slug: string | null
    logo_url: string | null
    address: string | null
    phone: string | null
    country_code: string
    timezone: string
    locale: string
    currency: string
    default_dial_code: string
    tax_label: string
    tax_number: string | null
    default_tax_percent: number
    enabled_specialties: string[]
    print_settings: Record<string, unknown>
}

export interface ClinicMembershipOption {
    clinicId: string
    clinicName: string
    clinicLogoUrl: string | null
    role: ClinicRole
    isProvider: boolean
    specialtyKeys: string[]
}

export interface ClinicContext {
    userId: string
    userEmail: string | null
    doctorName: string
    doctorSpecialization: string
    doctorPhotoUrl: string | null
    clinicId: string
    clinic: ActiveClinicSummary
    role: ClinicRole
    isProvider: boolean
    specialtyKeys: string[]
    permissions: ReadonlySet<PermissionKey>
    memberships: ClinicMembershipOption[]
}

interface RawMembershipRow {
    clinic_id: string
    role: string
    is_provider: boolean
    specialty_keys: string[] | null
    permissions_override: Record<string, boolean> | null
    status: string
    clinic: {
        id: string
        name: string
        slug: string | null
        logo_url: string | null
        address: string | null
        phone: string | null
        country_code: string | null
        timezone: string | null
        locale: string | null
        currency: string | null
        default_dial_code: string | null
        tax_label: string | null
        tax_number: string | null
        default_tax_percent: number | null
        enabled_specialties: string[] | null
        print_settings: Record<string, unknown> | null
    } | null
}

/**
 * Loads the authenticated user's active clinic context (cached per request).
 * Supports multi-clinic visiting doctors via ACTIVE_CLINIC_COOKIE validated against DB memberships.
 * Returns null if unauthenticated or if the user has no active clinic membership yet.
 */
export const getActiveClinicContext = cache(async (): Promise<ClinicContext | null> => {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return null

    const [cookieStore, { data: membershipsData }, { data: docRow }] = await Promise.all([
        cookies(),
        supabase
            .from('clinic_memberships')
            .select(
                `clinic_id, role, is_provider, specialty_keys, permissions_override, status,
                 clinic:clinics (
                    id, name, slug, logo_url, address, phone, country_code,
                    timezone, locale, currency, default_dial_code, tax_label,
                    tax_number, default_tax_percent, enabled_specialties, print_settings
                 )`
            )
            .eq('user_id', user.id)
            .eq('status', 'active'),
        supabase
            .from('doctors')
            .select('full_name, specialization, primary_specialty, profile_photo_url, clinic_name, clinic_logo_url, clinic_address, phone, print_settings')
            .eq('id', user.id)
            .maybeSingle(),
    ])

    const rawRows = (membershipsData ?? []) as unknown as RawMembershipRow[]
    const validRows = rawRows.filter(row => row.clinic && isClinicRole(row.role))

    // Graceful fallback if Phase 1 migration has not yet run on a legacy solo-doctor DB
    if (validRows.length === 0) {
        if (!docRow) return null
        const legacySpecialties = docRow.primary_specialty
            ? [docRow.primary_specialty]
            : ['general_medicine']
        return {
            userId: user.id,
            userEmail: user.email ?? null,
            doctorName: docRow.full_name || user.user_metadata?.full_name || 'Doctor',
            doctorSpecialization: docRow.specialization || 'Physician',
            doctorPhotoUrl: docRow.profile_photo_url || null,
            clinicId: user.id,
            clinic: {
                id: user.id,
                name: docRow.clinic_name || APP_BRAND.name,
                slug: null,
                logo_url: docRow.clinic_logo_url || null,
                address: docRow.clinic_address || null,
                phone: docRow.phone || null,
                country_code: APP_BRAND.defaultCountryCode,
                timezone: APP_BRAND.defaultTimeZone,
                locale: APP_BRAND.defaultLocale,
                currency: APP_BRAND.defaultCurrency,
                default_dial_code: APP_BRAND.defaultDialCode,
                tax_label: APP_BRAND.defaultTaxLabel,
                tax_number: null,
                default_tax_percent: APP_BRAND.defaultTaxPercent,
                enabled_specialties: legacySpecialties,
                print_settings: (docRow.print_settings as Record<string, unknown>) || {},
            },
            role: 'clinic_owner',
            isProvider: true,
            specialtyKeys: legacySpecialties,
            permissions: resolvePermissions('clinic_owner'),
            memberships: [],
        }
    }

    const requestedClinicId = cookieStore.get(ACTIVE_CLINIC_COOKIE)?.value
    const active =
        validRows.find(r => r.clinic_id === requestedClinicId) ?? validRows[0]
    const clinicRow = active.clinic!
    const role = active.role as ClinicRole

    const enabledSpecialties =
        clinicRow.enabled_specialties && clinicRow.enabled_specialties.length > 0
            ? clinicRow.enabled_specialties
            : ['general_medicine']

    const memberSpecialties =
        active.specialty_keys && active.specialty_keys.length > 0
            ? active.specialty_keys
            : enabledSpecialties

    return {
        userId: user.id,
        userEmail: user.email ?? null,
        doctorName: docRow?.full_name || user.user_metadata?.full_name || 'Doctor',
        doctorSpecialization: docRow?.specialization || 'Physician',
        doctorPhotoUrl: docRow?.profile_photo_url || null,
        clinicId: active.clinic_id,
        clinic: {
            id: clinicRow.id,
            name: clinicRow.name,
            slug: clinicRow.slug,
            logo_url: clinicRow.logo_url,
            address: clinicRow.address,
            phone: clinicRow.phone,
            country_code: clinicRow.country_code || APP_BRAND.defaultCountryCode,
            timezone: clinicRow.timezone || APP_BRAND.defaultTimeZone,
            locale: clinicRow.locale || APP_BRAND.defaultLocale,
            currency: clinicRow.currency || APP_BRAND.defaultCurrency,
            default_dial_code: clinicRow.default_dial_code || APP_BRAND.defaultDialCode,
            tax_label: clinicRow.tax_label || APP_BRAND.defaultTaxLabel,
            tax_number: clinicRow.tax_number,
            default_tax_percent: Number(clinicRow.default_tax_percent ?? 0),
            enabled_specialties: enabledSpecialties,
            print_settings: clinicRow.print_settings ?? {},
        },
        role,
        isProvider: Boolean(active.is_provider),
        specialtyKeys: memberSpecialties,
        permissions: resolvePermissions(role, active.permissions_override),
        memberships: validRows.map(r => ({
            clinicId: r.clinic_id,
            clinicName: r.clinic!.name,
            clinicLogoUrl: r.clinic!.logo_url,
            role: r.role as ClinicRole,
            isProvider: Boolean(r.is_provider),
            specialtyKeys:
                r.specialty_keys && r.specialty_keys.length > 0
                    ? r.specialty_keys
                    : r.clinic!.enabled_specialties || ['general_medicine'],
        })),
    }
})

/**
 * Fail-closed Server Action / Route Handler guard.
 * Enforces both authentication and RBAC permission on the active clinic membership.
 */
export async function requireClinicContext(
    permission: PermissionKey
): Promise<
    | { ok: true; ctx: ClinicContext; supabase: SupabaseClient }
    | { ok: false; error: string; status: 401 | 403 }
> {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) {
        return { ok: false, error: 'Not authenticated or no active clinic', status: 401 }
    }
    if (!ctx.permissions.has(permission)) {
        return { ok: false, error: 'Insufficient permissions for this action', status: 403 }
    }
    return { ok: true, ctx, supabase }
}
