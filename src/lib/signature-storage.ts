import crypto from 'node:crypto'

export const CONSENT_SIGNATURES_BUCKET = 'consent-signatures' as const
export const MAX_SIGNATURE_DATA_URL_LENGTH = 500_000
export const MAX_SIGNATURE_BYTES = 512 * 1024

const SIGNATURE_MIME_TO_EXT = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
} as const

type SignatureMime = keyof typeof SIGNATURE_MIME_TO_EXT
type SignatureExt = (typeof SIGNATURE_MIME_TO_EXT)[SignatureMime]

const DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/

export function isSupportedSignatureDataUrl(value: string): boolean {
    if (!value || value.length > MAX_SIGNATURE_DATA_URL_LENGTH) return false
    return DATA_URL_RE.test(value)
}

export function parseSignatureDataUrl(
    dataUrl: string
):
    | { ok: true; bytes: Buffer; contentType: SignatureMime; ext: SignatureExt }
    | { ok: false; error: string } {
    if (!dataUrl || dataUrl.length > MAX_SIGNATURE_DATA_URL_LENGTH) {
        return { ok: false, error: 'Invalid or oversized signature image' }
    }
    const match = DATA_URL_RE.exec(dataUrl)
    if (!match) {
        return { ok: false, error: 'Signature must be a PNG, JPEG, or WebP data URL' }
    }
    const contentType = match[1] as SignatureMime
    const bytes = Buffer.from(match[2], 'base64')
    if (bytes.length === 0 || bytes.length > MAX_SIGNATURE_BYTES) {
        return { ok: false, error: 'Signature image must be under 512KB' }
    }
    return {
        ok: true,
        bytes,
        contentType,
        ext: SIGNATURE_MIME_TO_EXT[contentType],
    }
}

export function buildConsentSignaturePath(
    clinicId: string,
    consentFormId: string,
    ext: SignatureExt
): string {
    return `${clinicId}/${consentFormId}-${crypto.randomUUID()}.${ext}`
}
