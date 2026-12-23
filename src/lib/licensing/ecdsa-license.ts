import { randomBytes, sign, verify } from 'node:crypto'

export const LICENSE_TOKEN_PREFIX = 'DPRO1'

export interface LicenseQuotas {
    maxProviders: number
    maxStaff: number
    maxLocations: number
    maxSpecialties: number
    maxTransfers: number
}

export interface LicensePayload {
    version: 1
    keyId: string
    clinicId: string
    installationId: string
    planSlug: string
    issuedAt: string
    expiresAt: string
    quotas: LicenseQuotas
}

export type LicenseVerifyFailureReason =
    | 'missing_key'
    | 'invalid_format'
    | 'invalid_signature'
    | 'installation_mismatch'
    | 'expired'
    | 'invalid_payload'

export type LicenseVerifyResult =
    | { ok: true; payload: LicensePayload }
    | { ok: false; reason: LicenseVerifyFailureReason }

export interface LicenseVerifier {
    verify(token: string, expectedInstallationId: string): Promise<LicenseVerifyResult>
}

export interface LicenseVerificationKeyEntry {
    keyId: string
    publicKeyPem: string
    status?: 'active' | 'retiring' | 'retired'
}

export type ParsedLicenseToken =
    | {
          ok: true
          payloadB64Url: string
          payloadRaw: unknown
          signatureB64Url: string
          signatureBytes: Buffer
      }
    | { ok: false; reason: 'invalid_format' }

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/
const REQUIRED_QUOTA_KEYS = [
    'maxProviders',
    'maxStaff',
    'maxLocations',
    'maxSpecialties',
    'maxTransfers',
] as const

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0
}

function isValidIsoTimestamp(value: unknown): value is string {
    return isNonEmptyString(value) && Number.isFinite(Date.parse(value))
}

function isNonNegativeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function canonicalizeValue(value: unknown): string {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') {
        return JSON.stringify(value)
    }

    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new TypeError('License payload cannot contain non-finite numbers')
        }
        return JSON.stringify(value)
    }

    if (Array.isArray(value)) {
        const items = value.map((item) => {
            if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
                return 'null'
            }
            return canonicalizeValue(item)
        })
        return `[${items.join(',')}]`
    }

    if (isPlainObject(value)) {
        const keys = Object.keys(value).sort()
        const entries: string[] = []
        for (const key of keys) {
            const propValue = value[key]
            if (propValue === undefined || typeof propValue === 'function' || typeof propValue === 'symbol') {
                continue
            }
            entries.push(`${JSON.stringify(key)}:${canonicalizeValue(propValue)}`)
        }
        return `{${entries.join(',')}}`
    }

    throw new TypeError('Unsupported value type in license payload')
}

function decodeBase64UrlStrict(segment: string): Buffer | null {
    if (!BASE64URL_PATTERN.test(segment)) {
        return null
    }
    const buffer = Buffer.from(segment, 'base64url')
    if (buffer.length === 0 || buffer.toString('base64url') !== segment) {
        return null
    }
    return buffer
}

function isValidLicensePayload(value: unknown): value is LicensePayload {
    if (!isPlainObject(value)) {
        return false
    }

    if (value.version !== 1) {
        return false
    }

    if (
        !isNonEmptyString(value.keyId) ||
        !isNonEmptyString(value.clinicId) ||
        !isNonEmptyString(value.installationId) ||
        !isNonEmptyString(value.planSlug)
    ) {
        return false
    }

    if (!isValidIsoTimestamp(value.issuedAt) || !isValidIsoTimestamp(value.expiresAt)) {
        return false
    }

    if (!isPlainObject(value.quotas)) {
        return false
    }

    for (const key of REQUIRED_QUOTA_KEYS) {
        if (!isNonNegativeInteger(value.quotas[key])) {
            return false
        }
    }

    return true
}

/**
 * Deterministically serializes a license payload with recursively sorted object keys
 * and preserved array order so ECDSA signatures are stable across key ordering.
 */
export function canonicalizeLicensePayload(payload: LicensePayload): string {
    return canonicalizeValue(payload)
}

/**
 * Signs a canonicalized license payload using ECDSA P-256 + SHA-256 (DER encoded, base64url).
 */
export function signLicensePayload(payload: LicensePayload, privateKeyPem: string): string {
    if (!isNonEmptyString(privateKeyPem)) {
        throw new Error('Private key PEM is required to sign license payloads')
    }
    const canonicalBytes = Buffer.from(canonicalizeLicensePayload(payload), 'utf8')
    return sign('sha256', canonicalBytes, privateKeyPem).toString('base64url')
}

/**
 * Packs a license payload and base64url ECDSA signature into the canonical token format:
 * `DPRO1.<payloadB64Url>.<signatureB64Url>`.
 */
export function formatLicenseToken(payload: LicensePayload, signatureB64Url: string): string {
    const trimmedSig = signatureB64Url.trim()
    if (!trimmedSig || !BASE64URL_PATTERN.test(trimmedSig)) {
        throw new Error('Signature must be a non-empty base64url string')
    }
    const payloadB64Url = Buffer.from(canonicalizeLicensePayload(payload), 'utf8').toString('base64url')
    return `${LICENSE_TOKEN_PREFIX}.${payloadB64Url}.${trimmedSig}`
}

/**
 * Parses and validates the outer envelope of a `DPRO1.<payload>.<signature>` token.
 */
export function parseLicenseToken(token: string): ParsedLicenseToken {
    if (typeof token !== 'string') {
        return { ok: false, reason: 'invalid_format' }
    }

    const trimmed = token.trim()
    if (!trimmed) {
        return { ok: false, reason: 'invalid_format' }
    }

    const parts = trimmed.split('.')
    if (parts.length !== 3 || parts[0] !== LICENSE_TOKEN_PREFIX) {
        return { ok: false, reason: 'invalid_format' }
    }

    const [, payloadB64Url, signatureB64Url] = parts
    const payloadBytes = decodeBase64UrlStrict(payloadB64Url)
    const signatureBytes = decodeBase64UrlStrict(signatureB64Url)
    if (!payloadBytes || !signatureBytes) {
        return { ok: false, reason: 'invalid_format' }
    }

    let payloadRaw: unknown
    try {
        payloadRaw = JSON.parse(payloadBytes.toString('utf8'))
    } catch {
        return { ok: false, reason: 'invalid_format' }
    }

    return {
        ok: true,
        payloadB64Url,
        payloadRaw,
        signatureB64Url,
        signatureBytes,
    }
}

/**
 * Verifies a signed license token offline using an ECDSA P-256 public key PEM.
 * Fails closed on missing key, malformed token, invalid signature, payload mismatch,
 * installation mismatch, or expiration.
 */
export function verifyLocalLicense(
    token: string,
    expectedInstallationId: string,
    publicKeyPem: string,
    nowIso?: string,
): LicenseVerifyResult {
    if (!isNonEmptyString(publicKeyPem)) {
        return { ok: false, reason: 'missing_key' }
    }

    const nowMs = nowIso === undefined ? Date.now() : Date.parse(nowIso)
    if (!Number.isFinite(nowMs)) {
        return { ok: false, reason: 'invalid_payload' }
    }

    const parsed = parseLicenseToken(token)
    if (!parsed.ok) {
        return { ok: false, reason: 'invalid_format' }
    }

    let canonicalBytes: Buffer
    try {
        canonicalBytes = Buffer.from(canonicalizeValue(parsed.payloadRaw), 'utf8')
    } catch {
        return { ok: false, reason: 'invalid_format' }
    }

    let isSignatureValid = false
    try {
        isSignatureValid = verify('sha256', canonicalBytes, publicKeyPem, parsed.signatureBytes)
    } catch {
        return { ok: false, reason: 'invalid_signature' }
    }

    if (!isSignatureValid) {
        return { ok: false, reason: 'invalid_signature' }
    }

    if (!isValidLicensePayload(parsed.payloadRaw)) {
        return { ok: false, reason: 'invalid_payload' }
    }

    if (!isNonEmptyString(expectedInstallationId)) {
        return { ok: false, reason: 'installation_mismatch' }
    }

    const normalizedActual = parsed.payloadRaw.installationId.trim().toLowerCase()
    const normalizedExpected = expectedInstallationId.trim().toLowerCase()
    if (normalizedActual !== normalizedExpected) {
        return { ok: false, reason: 'installation_mismatch' }
    }

    if (Date.parse(parsed.payloadRaw.expiresAt) <= nowMs) {
        return { ok: false, reason: 'expired' }
    }

    return { ok: true, payload: parsed.payloadRaw }
}

/**
 * Adapter implementing `LicenseVerifier` backed by local ECDSA P-256 verification.
 */
export function createLocalLicenseVerifier(publicKeyPem: string): LicenseVerifier {
    return {
        async verify(token: string, expectedInstallationId: string): Promise<LicenseVerifyResult> {
            return verifyLocalLicense(token, expectedInstallationId, publicKeyPem)
        },
    }
}

/**
 * Verifies a signed license token offline against a keyring of active/retiring
 * ECDSA P-256 public keys. Matches `payload.keyId` when present, rejects explicitly
 * retired keys without fallback, falls back across usable keys only when `keyId`
 * is unmatched and not retired, and fails closed when the keyring is empty or
 * signature verification fails.
 */
export function verifyLocalLicenseWithKeyring(
    token: string,
    expectedInstallationId: string,
    keyring: ReadonlyArray<LicenseVerificationKeyEntry>,
    nowIso?: string,
): LicenseVerifyResult {
    const nowMs = nowIso === undefined ? Date.now() : Date.parse(nowIso)
    if (!Number.isFinite(nowMs)) {
        return { ok: false, reason: 'invalid_payload' }
    }

    if (!Array.isArray(keyring) || keyring.length === 0) {
        return { ok: false, reason: 'missing_key' }
    }

    const retiredKeyIds = new Set<string>()
    const usableKeys: LicenseVerificationKeyEntry[] = []

    for (const entry of keyring) {
        if (!entry || !isNonEmptyString(entry.keyId)) {
            continue
        }
        const normalizedKeyId = entry.keyId.trim()
        if (entry.status === 'retired') {
            retiredKeyIds.add(normalizedKeyId)
            continue
        }
        if (isNonEmptyString(entry.publicKeyPem)) {
            usableKeys.push({
                keyId: normalizedKeyId,
                publicKeyPem: entry.publicKeyPem,
                status: entry.status,
            })
        }
    }

    if (usableKeys.length === 0) {
        return { ok: false, reason: 'missing_key' }
    }

    const parsed = parseLicenseToken(token)
    if (!parsed.ok) {
        return { ok: false, reason: 'invalid_format' }
    }

    const tokenKeyId =
        isPlainObject(parsed.payloadRaw) && isNonEmptyString(parsed.payloadRaw.keyId)
            ? parsed.payloadRaw.keyId.trim()
            : null

    if (tokenKeyId && retiredKeyIds.has(tokenKeyId)) {
        return { ok: false, reason: 'invalid_signature' }
    }

    const exactMatches = tokenKeyId
        ? usableKeys.filter((entry) => entry.keyId === tokenKeyId)
        : []
    const candidates = exactMatches.length > 0 ? exactMatches : usableKeys

    for (const candidate of candidates) {
        const result = verifyLocalLicense(
            token,
            expectedInstallationId,
            candidate.publicKeyPem,
            nowIso,
        )
        if (result.ok || result.reason !== 'invalid_signature') {
            return result
        }
    }

    return { ok: false, reason: 'invalid_signature' }
}

/**
 * Adapter implementing `LicenseVerifier` backed by a rotation-aware ECDSA P-256 keyring.
 */
export function createKeyringLicenseVerifier(
    keys: ReadonlyArray<LicenseVerificationKeyEntry>,
): LicenseVerifier {
    const snapshot: LicenseVerificationKeyEntry[] = keys.map((entry) => ({ ...entry }))
    return {
        async verify(token: string, expectedInstallationId: string): Promise<LicenseVerifyResult> {
            return verifyLocalLicenseWithKeyring(token, expectedInstallationId, snapshot)
        },
    }
}

/**
 * Generates a unique installation identifier formatted as `DPRO-INST-XXXX-XXXX-XXXX`.
 */
export function generateInstallationId(): string {
    const hex = randomBytes(6).toString('hex').toUpperCase()
    return `DPRO-INST-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`
}
