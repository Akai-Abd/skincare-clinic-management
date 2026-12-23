/**
 * PHI / PII scrubbing utility for Sentry `beforeSend` and structured logs.
 * Keeps compliance-sensitive healthcare fields out of third-party observability tools.
 */

const SENSITIVE_KEYS = new Set([
    'password',
    'token',
    'access_token',
    'refresh_token',
    'authorization',
    'cookie',
    'signature_data',
    'signature_storage_path',
    'signature_url',
    'phone',
    'mobile',
    'email',
    'full_name',
    'patient_name',
    'signed_by_name',
    'address',
    'address_street',
    'date_of_birth',
    'medical_history',
    'allergies',
    'confidential_notes',
    'subjective',
    'objective',
    'assessment',
    'plan',
    'chief_complaint',
    'diagnosis_summary',
    'notes',
    'note',
    'body',
    'reason',
    'content',
    'patient_code',
    'allergen',
    'reaction',
    'license_number',
    'tax_number',
    'medicine_name',
    'policy_number',
    'emergency_contact_phone',
])

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const PHONE_RE = /(?:\+?\d[\d\s\-()]{7,}\d)/g
const DATA_URL_RE = /data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/gi

export function scrubPhiString(value: string): string {
    return value
        .replace(DATA_URL_RE, '[REDACTED_IMAGE]')
        .replace(EMAIL_RE, '[REDACTED_EMAIL]')
        .replace(PHONE_RE, '[REDACTED_PHONE]')
}

export function scrubPhi<T>(input: T, depth = 0): T {
    if (depth > 6 || input === null || input === undefined) return input
    if (typeof input === 'string') return scrubPhiString(input) as unknown as T
    if (Array.isArray(input)) return input.map(item => scrubPhi(item, depth + 1)) as unknown as T
    if (input instanceof Error) {
        return {
            name: scrubPhiString(input.name),
            message: scrubPhiString(input.message),
            ...(input.stack ? { stack: scrubPhiString(input.stack) } : {}),
        } as unknown as T
    }
    if (typeof input === 'object') {
        const out: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
            if (SENSITIVE_KEYS.has(k.toLowerCase())) {
                out[k] = '[REDACTED]'
            } else {
                out[k] = scrubPhi(v, depth + 1)
            }
        }
        return out as T
    }
    return input
}

/** Drop-in Sentry `beforeSend` event scrubber. */
export function sentryBeforeSendPhiScrubber<T extends Record<string, unknown>>(event: T): T {
    return scrubPhi(event)
}
