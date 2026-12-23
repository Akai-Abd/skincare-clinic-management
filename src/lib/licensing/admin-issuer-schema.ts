import { z } from 'zod'

export const DAY_MS = 86_400_000
export const EXPIRING_SOON_DAYS = 7

export const SUBSCRIPTION_ID_REGEX = /^DPRO-INST-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PLAN_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,63}$/
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/

export type LicenseRecordType = 'order' | 'manual' | 'transfer'
export type LicenseDurationPreset = '1_month' | '6_months' | '1_year' | 'custom'
export type LicenseTransferPolicy = 'keep_original' | 'reset_remaining'
export type LicenseHistoryStatus = 'active' | 'expiring_soon' | 'expired' | 'revoked'
export type LicenseHistoryFilter = 'all' | LicenseHistoryStatus

export interface LicenseDurationPresetOption {
    value: LicenseDurationPreset
    label: string
    days: number | null
    defaultPlanSlug: string
    defaultPlanName: string
}

export const LICENSE_DURATION_PRESETS: readonly LicenseDurationPresetOption[] = [
    {
        value: '1_month',
        label: '1 Month',
        days: 30,
        defaultPlanSlug: 'starter-monthly',
        defaultPlanName: 'Starter Monthly',
    },
    {
        value: '6_months',
        label: '6 Months',
        days: 183,
        defaultPlanSlug: 'growth-6-month',
        defaultPlanName: 'Growth 6-Month',
    },
    {
        value: '1_year',
        label: '1 Year',
        days: 365,
        defaultPlanSlug: 'clinic-annual',
        defaultPlanName: 'Clinic Annual',
    },
    {
        value: 'custom',
        label: 'Custom',
        days: null,
        defaultPlanSlug: 'starter-monthly',
        defaultPlanName: 'Custom Plan',
    },
] as const

export function normalizeSubscriptionId(raw: string): string {
    return raw.trim().toUpperCase()
}

const optionalTrimmedString = (maxLength: number) =>
    z.preprocess(
        (val) => (typeof val === 'string' ? val.trim() : val ?? ''),
        z.string().max(maxLength),
    )

export const licenseClientDetailsSchema = z.object({
    clinicName: optionalTrimmedString(120),
    clientName: optionalTrimmedString(120),
    phone: z.preprocess(
        (val) => (typeof val === 'string' ? val.trim() : val ?? ''),
        z
            .string()
            .max(24, 'Phone number is too long')
            .refine(
                (val) => {
                    if (!val) return true
                    const digits = val.replace(/\D/g, '')
                    return digits.length >= 7 && digits.length <= 15
                },
                { message: 'Enter a valid phone number (7–15 digits)' },
            ),
    ),
    payment: optionalTrimmedString(120),
    address: optionalTrimmedString(400),
    notes: optionalTrimmedString(500),
})

export type LicenseClientDetails = z.infer<typeof licenseClientDetailsSchema>

export const issueManualLicenseSchema = z
    .object({
        clinicId: z
            .preprocess(
                (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
                z.string().trim().regex(UUID_REGEX, 'Select a valid clinic').optional(),
            ),
        subscriptionId: z.preprocess(
            (val) => (typeof val === 'string' ? normalizeSubscriptionId(val) : val),
            z
                .string()
                .regex(
                    SUBSCRIPTION_ID_REGEX,
                    'Subscription ID must match DPRO-INST-XXXX-XXXX-XXXX',
                ),
        ),
        durationPreset: z.enum(['1_month', '6_months', '1_year', 'custom']),
        customExpiresDate: z.preprocess(
            (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
            z.string().trim().regex(ISO_DATE_REGEX, 'Choose a valid expiry date (YYYY-MM-DD)').optional(),
        ),
        planSlug: z.string().trim().regex(PLAN_SLUG_REGEX, 'Select a valid plan tier'),
        planName: optionalTrimmedString(120),
        stackOnExistingExpiry: z.boolean().default(true),
        clientDetails: licenseClientDetailsSchema,
    })
    .superRefine((data, ctx) => {
        if (data.durationPreset === 'custom' && !data.customExpiresDate) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['customExpiresDate'],
                message: 'Select a custom expiry date',
            })
        }
    })

export type IssueManualLicenseInput = z.input<typeof issueManualLicenseSchema>

export const transferLicenseSchema = z
    .object({
        sourceMode: z.enum(['existing', 'token']),
        sourceLicenseId: z.preprocess(
            (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
            z.string().trim().regex(UUID_REGEX, 'Select a valid license record').optional(),
        ),
        sourceLicenseToken: z.preprocess(
            (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
            z.string().trim().min(20, 'Paste a valid signed license key').max(4096, 'License key is too long').optional(),
        ),
        newSubscriptionId: z.preprocess(
            (val) => (typeof val === 'string' ? normalizeSubscriptionId(val) : val),
            z
                .string()
                .regex(
                    SUBSCRIPTION_ID_REGEX,
                    'New Subscription ID must match DPRO-INST-XXXX-XXXX-XXXX',
                ),
        ),
        transferPolicy: z.enum(['keep_original', 'reset_remaining']),
        clientDetails: licenseClientDetailsSchema,
    })
    .superRefine((data, ctx) => {
        if (data.sourceMode === 'existing' && !data.sourceLicenseId) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['sourceLicenseId'],
                message: 'Select an active license to transfer',
            })
        }
        if (data.sourceMode === 'token' && !data.sourceLicenseToken) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['sourceLicenseToken'],
                message: 'Paste the existing DPRO1 license key to verify',
            })
        }
    })

export type TransferLicenseInput = z.input<typeof transferLicenseSchema>

/**
 * Computes the expiry ISO timestamp for manual issuance using either a duration preset
 * (optionally stacking onto an existing future expiry) or an explicit end-of-day IST date.
 */
export function computeManualExpiryIso(params: {
    preset: LicenseDurationPreset
    customExpiresDate?: string
    durationDays?: number | null
    existingExpiresAt?: string | null
    stackOnExistingExpiry?: boolean
    nowIso?: string
}): { ok: true; expiresAt: string } | { ok: false; error: string } {
    const nowMs = params.nowIso ? Date.parse(params.nowIso) : Date.now()
    if (!Number.isFinite(nowMs)) {
        return { ok: false, error: 'Invalid reference timestamp' }
    }

    if (params.preset === 'custom') {
        if (!params.customExpiresDate || !ISO_DATE_REGEX.test(params.customExpiresDate)) {
            return { ok: false, error: 'Choose a valid custom expiry date' }
        }
        const customMs = Date.parse(`${params.customExpiresDate}T23:59:59.000+05:30`)
        if (!Number.isFinite(customMs)) {
            return { ok: false, error: 'Choose a valid custom expiry date' }
        }
        if (customMs <= nowMs) {
            return { ok: false, error: 'Custom expiry date must be in the future' }
        }
        return { ok: true, expiresAt: new Date(customMs).toISOString() }
    }

    const presetOption = LICENSE_DURATION_PRESETS.find((option) => option.value === params.preset)
    const fallbackDays = presetOption?.days ?? null
    const days =
        typeof params.durationDays === 'number' && Number.isFinite(params.durationDays) && params.durationDays > 0
            ? params.durationDays
            : fallbackDays

    if (!days || days <= 0) {
        return { ok: false, error: 'Invalid duration preset selected' }
    }

    const existingMs = params.existingExpiresAt ? Date.parse(params.existingExpiresAt) : Number.NaN
    const baseMs =
        params.stackOnExistingExpiry !== false && Number.isFinite(existingMs)
            ? Math.max(nowMs, existingMs)
            : nowMs

    return { ok: true, expiresAt: new Date(baseMs + days * DAY_MS).toISOString() }
}

/**
 * Computes the replacement expiry timestamp when transferring an active license to a new
 * Subscription ID. `keep_original` preserves the old expiry verbatim; `reset_remaining`
 * grants the remaining whole days rounded up starting from the transfer timestamp.
 */
export function computeTransferredExpiryIso(params: {
    oldExpiresAt: string
    policy: LicenseTransferPolicy
    nowIso?: string
}): { ok: true; expiresAt: string } | { ok: false; error: string } {
    const nowMs = params.nowIso ? Date.parse(params.nowIso) : Date.now()
    const oldExpiresMs = Date.parse(params.oldExpiresAt)

    if (!Number.isFinite(nowMs) || !Number.isFinite(oldExpiresMs)) {
        return { ok: false, error: 'Invalid license expiry timestamp' }
    }

    if (oldExpiresMs <= nowMs) {
        return { ok: false, error: 'Cannot transfer an expired license' }
    }

    if (params.policy === 'keep_original') {
        return { ok: true, expiresAt: new Date(oldExpiresMs).toISOString() }
    }

    const remainingDays = Math.max(1, Math.ceil((oldExpiresMs - nowMs) / DAY_MS))
    return { ok: true, expiresAt: new Date(nowMs + remainingDays * DAY_MS).toISOString() }
}

/**
 * Returns true when syncing a transferred license back to `clinic_subscriptions` failed
 * either with a database error or by matching zero rows.
 */
export function hasSubscriptionSyncFailure(error: unknown, updatedRow: unknown): boolean {
    return Boolean(error || !updatedRow)
}

/**
 * Derives the operator history badge status for an issued clinic license.
 */
export function classifyLicenseStatus(
    license: { expiresAt: string; revokedAt: string | null },
    nowMs: number,
): LicenseHistoryStatus {
    if (license.revokedAt) {
        return 'revoked'
    }
    const expiresMs = Date.parse(license.expiresAt)
    if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs)) {
        return 'expired'
    }
    if (expiresMs <= nowMs) {
        return 'expired'
    }
    if (expiresMs - nowMs <= EXPIRING_SOON_DAYS * DAY_MS) {
        return 'expiring_soon'
    }
    return 'active'
}

export const LICENSE_HISTORY_CSV_HEADERS: { label: string; key: string }[] = [
    { label: 'Issued At', key: 'issuedAt' },
    { label: 'Subscription ID', key: 'installationId' },
    { label: 'Plan', key: 'planLabel' },
    { label: 'Clinic / Hospital', key: 'clinicName' },
    { label: 'Client Name', key: 'clientName' },
    { label: 'Phone / Contact', key: 'phone' },
    { label: 'Address', key: 'address' },
    { label: 'Payment', key: 'payment' },
    { label: 'Notes', key: 'notes' },
    { label: 'Expires At', key: 'expiresAt' },
    { label: 'Status', key: 'status' },
    { label: 'Type', key: 'licenseType' },
    { label: 'Key ID', key: 'keyId' },
    { label: 'Revoked Reason', key: 'revokedReason' },
]
