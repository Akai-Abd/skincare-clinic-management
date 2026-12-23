import { createHash, createPrivateKey, createPublicKey, timingSafeEqual } from 'node:crypto'
import { isMissingRelationError, type PostgrestErrorLike } from '../auth/admin-query-helpers.ts'
import {
    createKeyringLicenseVerifier,
    type LicenseVerificationKeyEntry,
    type LicenseVerifier,
} from './ecdsa-license.ts'

export interface EcdsaKeyPairCheckResult {
    configured: boolean
    matches: boolean | null
}

export interface RawLicenseSigningKeyRow {
    key_id: unknown
    public_key_pem: unknown
    status: unknown
}

export type ParsedEcdsaPublicKeyResult =
    | { ok: true; spkiPem: string; spkiDer: Buffer; fingerprintSha256: string }
    | { ok: false; error: string }

/**
 * Normalizes PEM values read from env vars or DB rows by trimming whitespace
 * and converting literal escaped `\n` sequences into real newlines.
 */
export function normalizePemEnv(raw: string | undefined): string {
    if (!raw) return ''
    return raw.trim().replace(/\\n/g, '\n')
}

function isValidKeyStatus(value: unknown): value is 'active' | 'retiring' | 'retired' {
    return value === 'active' || value === 'retiring' || value === 'retired'
}

/**
 * Derives canonical SPKI DER bytes from a valid ECDSA P-256 SPKI public key PEM.
 * Returns null for private keys, non-P-256 curves, or malformed inputs.
 */
export function deriveSpkiDerFromPublicPem(rawPem: string): Buffer | null {
    const normalized = normalizePemEnv(rawPem)
    if (!normalized || /private\s+key/i.test(normalized)) {
        return null
    }
    try {
        const keyObject = createPublicKey(normalized)
        if (
            keyObject.type !== 'public' ||
            keyObject.asymmetricKeyType !== 'ec' ||
            keyObject.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
        ) {
            return null
        }
        return keyObject.export({ type: 'spki', format: 'der' })
    } catch {
        return null
    }
}

/**
 * Derives canonical SPKI DER bytes from a valid ECDSA P-256 private key PEM.
 * Never returns private key bytes.
 */
export function deriveSpkiDerFromPrivatePem(rawPem: string): Buffer | null {
    const normalized = normalizePemEnv(rawPem)
    if (!normalized) {
        return null
    }
    try {
        const privateKey = createPrivateKey(normalized)
        if (
            privateKey.asymmetricKeyType !== 'ec' ||
            privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
        ) {
            return null
        }
        const derivedPublic = createPublicKey(privateKey)
        return derivedPublic.export({ type: 'spki', format: 'der' })
    } catch {
        return null
    }
}

/**
 * Validates and normalizes an ECDSA P-256 (`prime256v1`) SPKI public key PEM.
 * Strictly rejects private keys, RSA keys, non-P-256 curves, and malformed inputs.
 */
export function parseAndNormalizeEcdsaP256PublicKey(rawPem: string): ParsedEcdsaPublicKeyResult {
    const normalized = normalizePemEnv(rawPem)
    if (!normalized) {
        return { ok: false, error: 'Public key PEM is required' }
    }
    if (/private\s+key/i.test(normalized)) {
        return {
            ok: false,
            error: 'Private keys are not allowed; provide a public key PEM only',
        }
    }
    if (
        !normalized.includes('-----BEGIN PUBLIC KEY-----') ||
        !normalized.includes('-----END PUBLIC KEY-----')
    ) {
        return { ok: false, error: 'Provide a valid PEM-encoded SPKI public key' }
    }
    try {
        const keyObject = createPublicKey(normalized)
        if (keyObject.type !== 'public') {
            return { ok: false, error: 'Only SPKI public keys are allowed' }
        }
        if (keyObject.asymmetricKeyType !== 'ec') {
            return {
                ok: false,
                error: 'Public key must be an ECDSA key on curve P-256 (prime256v1)',
            }
        }
        if (keyObject.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
            return {
                ok: false,
                error: 'Public key must use curve P-256 (prime256v1)',
            }
        }
        const spkiDer = keyObject.export({ type: 'spki', format: 'der' })
        const spkiPem = keyObject.export({ type: 'spki', format: 'pem' }).toString().trim()
        const fingerprintSha256 = createHash('sha256').update(spkiDer).digest('hex').toUpperCase()
        return { ok: true, spkiPem, spkiDer, fingerprintSha256 }
    } catch {
        return { ok: false, error: 'Invalid or malformed ECDSA P-256 public key PEM' }
    }
}

/**
 * Merges DB `license_signing_keys` rows with the env fallback public key.
 * DB rows are authoritative for their `key_id` — in particular, a `retired` DB row
 * blocks the env fallback from resurrecting that same `key_id`.
 */
export function buildMergedVerificationKeyring(params: {
    dbRows: ReadonlyArray<RawLicenseSigningKeyRow>
    envKeyId: string
    envPublicKeyPem: string
}): LicenseVerificationKeyEntry[] {
    const keyring: LicenseVerificationKeyEntry[] = []
    const seenKeyIds = new Set<string>()

    for (const row of params.dbRows) {
        const keyId = typeof row.key_id === 'string' ? row.key_id.trim() : ''
        const publicKeyPem =
            typeof row.public_key_pem === 'string' ? normalizePemEnv(row.public_key_pem) : ''
        const status = isValidKeyStatus(row.status) ? row.status : null
        if (!keyId || !status) continue
        seenKeyIds.add(keyId)
        keyring.push({
            keyId,
            publicKeyPem,
            status,
        })
    }

    const normalizedEnvKeyId = params.envKeyId.trim()
    const normalizedEnvPem = normalizePemEnv(params.envPublicKeyPem)
    if (normalizedEnvKeyId && normalizedEnvPem && !seenKeyIds.has(normalizedEnvKeyId)) {
        keyring.push({
            keyId: normalizedEnvKeyId,
            publicKeyPem: normalizedEnvPem,
            status: 'active',
        })
    }

    return keyring
}

/**
 * Loads the DB `license_signing_keys` keyring and returns a rotation-aware verifier.
 * Only falls back to the env key when the table does not exist yet (`42P01`/`PGRST205`).
 * Fails closed on any other DB error or exception so a retired env key is never resurrected
 * during a database outage.
 */
export async function loadKeyringVerifier(params: {
    fetchKeys: () => PromiseLike<{
        data: ReadonlyArray<RawLicenseSigningKeyRow> | null
        error: PostgrestErrorLike | null
    }>
    envKeyId: string
    envPublicKeyPem: string
    onError?: (event: string, code?: string | null) => void
}): Promise<{ ok: true; verifier: LicenseVerifier } | { ok: false; error: string }> {
    let dbRows: ReadonlyArray<RawLicenseSigningKeyRow> = []

    try {
        const { data, error } = await params.fetchKeys()
        if (error) {
            if (!isMissingRelationError(error)) {
                params.onError?.('license_keyring_load_failed', error.code)
                return {
                    ok: false,
                    error: 'License verification keyring is temporarily unavailable',
                }
            }
        } else {
            dbRows = data ?? []
        }
    } catch {
        params.onError?.('license_keyring_load_exception')
        return {
            ok: false,
            error: 'License verification keyring is temporarily unavailable',
        }
    }

    const keyring = buildMergedVerificationKeyring({
        dbRows,
        envKeyId: params.envKeyId,
        envPublicKeyPem: params.envPublicKeyPem,
    })

    return { ok: true, verifier: createKeyringLicenseVerifier(keyring) }
}

/**
 * Checks whether the configured ECDSA P-256 private key PEM derives the exact
 * same SPKI public key DER bytes as the configured public key PEM.
 * Never returns or logs PEM contents.
 */
export function checkEcdsaKeyPairMatch(
    privateKeyPem?: string,
    publicKeyPem?: string,
): EcdsaKeyPairCheckResult {
    const trimmedPrivate = normalizePemEnv(privateKeyPem)
    const trimmedPublic = normalizePemEnv(publicKeyPem)

    if (!trimmedPrivate || !trimmedPublic) {
        return { configured: false, matches: null }
    }

    try {
        const derivedDer = deriveSpkiDerFromPrivatePem(trimmedPrivate)
        const expectedDer = deriveSpkiDerFromPublicPem(trimmedPublic)
        if (!derivedDer || !expectedDer) {
            return { configured: true, matches: false }
        }

        const matches =
            derivedDer.length === expectedDer.length &&
            timingSafeEqual(derivedDer, expectedDer)

        return { configured: true, matches }
    } catch {
        return { configured: true, matches: false }
    }
}
