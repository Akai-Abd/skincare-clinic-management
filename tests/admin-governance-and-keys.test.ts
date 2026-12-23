import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
    createKeyringLicenseVerifier,
    formatLicenseToken,
    signLicensePayload,
    verifyLocalLicenseWithKeyring,
    type LicensePayload,
    type LicenseVerificationKeyEntry,
} from '../src/lib/licensing/ecdsa-license.ts'
import {
    buildMergedVerificationKeyring,
    checkEcdsaKeyPairMatch,
    loadKeyringVerifier,
    parseAndNormalizeEcdsaP256PublicKey,
} from '../src/lib/licensing/key-pair-check.ts'
import {
    registerPublicKeySchema,
    updateKeyStatusSchema,
    upsertPlatformAdminSchema,
} from '../src/lib/licensing/saas-admin-schema.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

function buildSamplePayload(keyId: string, overrides?: Partial<LicensePayload>): LicensePayload {
    return {
        version: 1,
        keyId,
        clinicId: '11111111-1111-4111-8111-111111111111',
        installationId: 'DPRO-INST-ABCD-1234-EF56',
        planSlug: 'clinic-annual',
        issuedAt: '2026-12-01T00:00:00.000Z',
        expiresAt: '2027-12-01T00:00:00.000Z',
        quotas: {
            maxProviders: 15,
            maxStaff: 50,
            maxLocations: 5,
            maxSpecialties: 20,
            maxTransfers: 5,
        },
        ...overrides,
    }
}

describe('Task 7: admin-governance.ts server action contracts', () => {
    it('should export only async functions from the use server module and enforce RBAC + MFA gates', () => {
        const src = readRepoFile('src/actions/admin-governance.ts')
        assert.match(src, /^'use server'/m)
        assert.doesNotMatch(src, /export function /)
        assert.doesNotMatch(src, /export const /)

        for (const fnName of [
            'listPlatformAdmins',
            'upsertPlatformAdmin',
            'removePlatformAdmin',
            'listLicenseSigningKeys',
            'registerLicenseSigningKey',
            'updateLicenseSigningKeyStatus',
        ]) {
            assert.match(src, new RegExp(`export async function ${fnName}\\(`), `Missing ${fnName}`)
        }

        // Strict RBAC permissions
        const govGuards = src.match(/requirePlatformAdminAction\('governance:manage'/g) ?? []
        const keyGuards = src.match(/requirePlatformAdminAction\('keys:manage'/g) ?? []
        assert.equal(govGuards.length, 3, 'Expected governance:manage guard on all 3 admin CRUD actions')
        assert.equal(keyGuards.length, 3, 'Expected keys:manage guard on all 3 keyring actions')

        // Step-up MFA on destructive remove & retire operations
        assert.match(
            src,
            /requirePlatformAdminAction\('governance:manage',\s*\{\s*requireStepUp:\s*true\s*\}\)/,
        )
        assert.match(
            src,
            /evaluateAal2Requirement\(\{\s*requireAal2:\s*true,\s*aal:\s*context\.aal,\s*isDestructive:\s*true,\s*\}\)/,
        )

        // Never expose raw env allowlist or private key material
        assert.match(src, /envAdminCount/)
        assert.doesNotMatch(src, /allowlistEmails|envEmails\s*:/)
        assert.doesNotMatch(src, /BEGIN (?:EC )?PRIVATE KEY/)
        assert.doesNotMatch(src, /console\.(?:log|error|warn)\([^)]*private/i)
        assert.doesNotMatch(src, /console\.(?:log|error|warn)\([^)]*PLATFORM_ADMIN_EMAILS/i)

        // Self-lockout protections
        assert.match(src, /Complete MFA verification \(AAL2\) before requiring AAL2 on your own account\./)
        assert.match(src, /You cannot deactivate or demote your own super_admin account\./)
        assert.match(src, /You cannot remove your own active super_admin account\./)

        // Real ECDSA P-256 public key validation via shared node:crypto helper + terminal retired guard
        assert.match(src, /parseAndNormalizeEcdsaP256PublicKey\(/)
        assert.match(src, /deriveSpkiDerFromPrivatePem\(/)
        assert.match(src, /deriveSpkiDerFromPublicPem\(/)
        assert.match(src, /timingSafeEqual\(/)
        assert.match(src, /checkEcdsaKeyPairMatch\(/)
        assert.match(src, /Retired keys cannot be reactivated/)
        assert.match(src, /\.neq\('status',\s*'retired'\)/)

        // Uses insert (not silent upsert overwrite) when id is omitted and rejects duplicate email
        assert.match(src, /\.from\('platform_admins'\)\.insert\(/)
        assert.doesNotMatch(src, /\.upsert\(/)
        assert.match(src, /An operator with that email already exists\./)

        // Missing-relation graceful fallback, audit events, and revalidation
        assert.match(src, /isMissingRelationError\(/)
        assert.match(src, /\.delete\(\)\s*\.eq\('id',\s*parsedId\.data\)\s*\.select\('id'\)\s*\.maybeSingle\(\)/)
        assert.match(src, /Operator not found or already removed\./)
        const auditMatches = src.match(/logAuditEvent\(/g) ?? []
        assert.ok(auditMatches.length >= 4, 'Expected logAuditEvent on upsert, remove, register, and status update')
        assert.match(src, /revalidatePath\('\/admin\/settings'\)/)
    })

    it('should validate Zod schemas for platform admins, public keys, and key status transitions', () => {
        const p256 = generateKeyPairSync('ec', {
            namedCurve: 'prime256v1',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })

        // Platform admin schema normalizes email and defaults safely
        const validAdmin = upsertPlatformAdminSchema.safeParse({
            email: '  Billing.Ops@ClinicDomain.IN  ',
            role: 'billing_desk',
            requireAal2: true,
            isActive: true,
            notes: ' Billing desk operator ',
        })
        assert.equal(validAdmin.success, true)
        if (validAdmin.success) {
            assert.equal(validAdmin.data.email, 'billing.ops@clinicdomain.in')
            assert.equal(validAdmin.data.notes, 'Billing desk operator')
        }
        assert.equal(
            upsertPlatformAdminSchema.safeParse({ email: 'not-an-email', role: 'support' }).success,
            false,
        )
        assert.equal(
            upsertPlatformAdminSchema.safeParse({ email: 'ok@clinic.in', role: 'owner' }).success,
            false,
        )

        // Public key schema accepts SPKI public key and strictly rejects private key PEM
        assert.equal(
            registerPublicKeySchema.safeParse({
                keyId: 'dpro-key-2027',
                publicKeyPem: p256.publicKey,
                label: '2027 key',
            }).success,
            true,
        )
        assert.equal(
            registerPublicKeySchema.safeParse({
                keyId: 'dpro-key-2027',
                publicKeyPem: p256.privateKey,
                label: 'leaked private key',
            }).success,
            false,
        )
        assert.equal(
            registerPublicKeySchema.safeParse({
                keyId: 'bad key id with spaces',
                publicKeyPem: p256.publicKey,
            }).success,
            false,
        )

        // Key status schema allows only active | retiring | retired
        assert.equal(updateKeyStatusSchema.safeParse({ keyId: 'dpro-key-1', status: 'retiring' }).success, true)
        assert.equal(updateKeyStatusSchema.safeParse({ keyId: 'dpro-key-1', status: 'retired' }).success, true)
        assert.equal(updateKeyStatusSchema.safeParse({ keyId: 'dpro-key-1', status: 'deleted' }).success, false)
    })

    it('should validate P-256 public keys and reject P-384, RSA, private keys, and malformed PEMs', () => {
        const p256 = generateKeyPairSync('ec', {
            namedCurve: 'prime256v1',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
        const p384 = generateKeyPairSync('ec', {
            namedCurve: 'secp384r1',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
        const rsa = generateKeyPairSync('rsa', {
            modulusLength: 2048,
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })

        // checkEcdsaKeyPairMatch checks
        assert.deepEqual(checkEcdsaKeyPairMatch(p256.privateKey, p256.publicKey), {
            configured: true,
            matches: true,
        })
        assert.deepEqual(checkEcdsaKeyPairMatch(p256.privateKey, p384.publicKey), {
            configured: true,
            matches: false,
        })
        assert.deepEqual(checkEcdsaKeyPairMatch(rsa.privateKey, rsa.publicKey), {
            configured: true,
            matches: false,
        })

        // parseAndNormalizeEcdsaP256PublicKey accepts valid P-256 (including escaped \n)
        const escapedPem = p256.publicKey.replace(/\n/g, '\\n')
        const parsedValid = parseAndNormalizeEcdsaP256PublicKey(escapedPem)
        assert.equal(parsedValid.ok, true)
        if (parsedValid.ok) {
            assert.match(parsedValid.spkiPem, /^-----BEGIN PUBLIC KEY-----\n/)
            assert.match(parsedValid.fingerprintSha256, /^[0-9A-F]{64}$/)
            assert.ok(parsedValid.spkiDer.length > 0)
        }

        // Rejects P-384, RSA, private keys, empty, and malformed PEMs
        assert.equal(parseAndNormalizeEcdsaP256PublicKey(p384.publicKey).ok, false)
        assert.equal(parseAndNormalizeEcdsaP256PublicKey(rsa.publicKey).ok, false)
        assert.equal(parseAndNormalizeEcdsaP256PublicKey(p256.privateKey).ok, false)
        assert.equal(parseAndNormalizeEcdsaP256PublicKey('').ok, false)
        assert.equal(
            parseAndNormalizeEcdsaP256PublicKey(
                '-----BEGIN PUBLIC KEY-----\nnot-valid-base64\n-----END PUBLIC KEY-----',
            ).ok,
            false,
        )
    })
})

describe('Task 7: keyring verification and subscriptions.ts wiring', () => {
    it('should verify active/retiring keys and strictly reject retired keys without env resurrection', async () => {
        const key1 = generateKeyPairSync('ec', {
            namedCurve: 'prime256v1',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
        const key2 = generateKeyPairSync('ec', {
            namedCurve: 'prime256v1',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
        const nowIso = '2026-12-23T09:00:00.000Z'

        const payload1 = buildSamplePayload('dpro-key-1')
        const token1 = formatLicenseToken(payload1, signLicensePayload(payload1, key1.privateKey))
        const payload2 = buildSamplePayload('dpro-key-2')
        const token2 = formatLicenseToken(payload2, signLicensePayload(payload2, key2.privateKey))

        // Active + retiring overlap succeeds for both tokens
        const overlapKeyring: LicenseVerificationKeyEntry[] = [
            { keyId: 'dpro-key-2', publicKeyPem: key2.publicKey, status: 'active' },
            { keyId: 'dpro-key-1', publicKeyPem: key1.publicKey, status: 'retiring' },
        ]
        assert.equal(
            verifyLocalLicenseWithKeyring(token1, payload1.installationId, overlapKeyring, nowIso).ok,
            true,
        )
        assert.equal(
            verifyLocalLicenseWithKeyring(token2, payload2.installationId, overlapKeyring, nowIso).ok,
            true,
        )

        // Retired key_id is strictly rejected even when another active key exists
        const retiredKeyring: LicenseVerificationKeyEntry[] = [
            { keyId: 'dpro-key-2', publicKeyPem: key2.publicKey, status: 'active' },
            { keyId: 'dpro-key-1', publicKeyPem: key1.publicKey, status: 'retired' },
        ]
        assert.deepEqual(
            verifyLocalLicenseWithKeyring(token1, payload1.installationId, retiredKeyring, nowIso),
            { ok: false, reason: 'invalid_signature' },
        )
        const adapter = createKeyringLicenseVerifier(retiredKeyring)
        assert.equal((await adapter.verify(token2, payload2.installationId)).ok, true)
        assert.equal((await adapter.verify(token1, payload1.installationId)).ok, false)

        // Only key marked retired fails closed with missing_key
        assert.deepEqual(
            verifyLocalLicenseWithKeyring(
                token1,
                payload1.installationId,
                [{ keyId: 'dpro-key-1', publicKeyPem: key1.publicKey, status: 'retired' }],
                nowIso,
            ),
            { ok: false, reason: 'missing_key' },
        )
    })

    it('should fail closed on DB errors/exceptions and only fall back to env key when table is missing', async () => {
        const key1 = generateKeyPairSync('ec', {
            namedCurve: 'prime256v1',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
        const key2 = generateKeyPairSync('ec', {
            namedCurve: 'prime256v1',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
        const payload1 = buildSamplePayload('dpro-key-1')
        const token1 = formatLicenseToken(payload1, signLicensePayload(payload1, key1.privateKey))
        const payload2 = buildSamplePayload('dpro-key-2')
        const token2 = formatLicenseToken(payload2, signLicensePayload(payload2, key2.privateKey))

        // (a) Missing table (42P01 & PGRST205) falls back cleanly to env key
        for (const code of ['42P01', 'PGRST205']) {
            const missingRes = await loadKeyringVerifier({
                fetchKeys: async () => ({ data: null, error: { code, message: 'missing table' } }),
                envKeyId: 'dpro-key-1',
                envPublicKeyPem: key1.publicKey,
            })
            assert.equal(missingRes.ok, true, `Expected fallback for ${code}`)
            if (missingRes.ok) {
                assert.equal((await missingRes.verifier.verify(token1, payload1.installationId)).ok, true)
            }
        }

        // (b) Non-missing-relation DB error fails closed (never resurrects env key)
        const loggedEvents: Array<{ event: string; code?: string | null }> = []
        const dbErrRes = await loadKeyringVerifier({
            fetchKeys: async () => ({ data: null, error: { code: '57014', message: 'statement timeout' } }),
            envKeyId: 'dpro-key-1',
            envPublicKeyPem: key1.publicKey,
            onError: (event, code) => loggedEvents.push({ event, code }),
        })
        assert.deepEqual(dbErrRes, {
            ok: false,
            error: 'License verification keyring is temporarily unavailable',
        })
        assert.equal(loggedEvents.length, 1)
        assert.equal(loggedEvents[0]?.event, 'license_keyring_load_failed')
        assert.equal(loggedEvents[0]?.code, '57014')

        // (b2) Thrown exception fails closed
        const thrownRes = await loadKeyringVerifier({
            fetchKeys: async () => {
                throw new Error('network outage')
            },
            envKeyId: 'dpro-key-1',
            envPublicKeyPem: key1.publicKey,
            onError: (event, code) => loggedEvents.push({ event, code }),
        })
        assert.deepEqual(thrownRes, {
            ok: false,
            error: 'License verification keyring is temporarily unavailable',
        })
        assert.equal(loggedEvents[1]?.event, 'license_keyring_load_exception')

        // (c) DB retired row blocks env fallback for the same keyId even with matching PEM
        const merged = buildMergedVerificationKeyring({
            dbRows: [
                { key_id: 'dpro-key-1', public_key_pem: key1.publicKey, status: 'retired' },
                { key_id: 'dpro-key-2', public_key_pem: key2.publicKey, status: 'active' },
            ],
            envKeyId: 'dpro-key-1',
            envPublicKeyPem: key1.publicKey,
        })
        assert.equal(merged.filter((entry) => entry.keyId === 'dpro-key-1').length, 1)
        assert.equal(merged.find((entry) => entry.keyId === 'dpro-key-1')?.status, 'retired')

        const retiredLoaded = await loadKeyringVerifier({
            fetchKeys: async () => ({
                data: [
                    { key_id: 'dpro-key-1', public_key_pem: key1.publicKey, status: 'retired' },
                    { key_id: 'dpro-key-2', public_key_pem: key2.publicKey, status: 'active' },
                ],
                error: null,
            }),
            envKeyId: 'dpro-key-1',
            envPublicKeyPem: key1.publicKey,
        })
        assert.equal(retiredLoaded.ok, true)
        if (retiredLoaded.ok) {
            assert.deepEqual(await retiredLoaded.verifier.verify(token1, payload1.installationId), {
                ok: false,
                reason: 'invalid_signature',
            })
            assert.equal((await retiredLoaded.verifier.verify(token2, payload2.installationId)).ok, true)
        }
    })

    it('should wire loadKeyringVerifier into src/actions/subscriptions.ts cleanly', () => {
        const src = readRepoFile('src/actions/subscriptions.ts')
        assert.doesNotMatch(src, /export function /)
        assert.doesNotMatch(src, /export const /)

        // Preserves existing Phase 4 contracts
        assert.match(src, /LICENSE_VERIFIER_MODE/)
        assert.match(src, /LICENSE_SIGNING_PUBLIC_KEY_PEM/)
        assert.match(src, /createLocalLicenseVerifier\(/)

        // Single keyring loader call inside activateLicenseKey (no redundant pre-check)
        assert.match(src, /async function resolveLicenseVerifierWithKeyring\(/)
        assert.match(src, /return loadKeyringVerifier\(/)
        assert.match(src, /await resolveLicenseVerifierWithKeyring\(serviceSupabase\)/)
        assert.match(src, /\.from\('license_signing_keys'\)/)
        assert.match(src, /\.in\('status',\s*\['active',\s*'retiring',\s*'retired'\]\)/)
        const resolveCalls = src.match(/=\s*resolveLicenseVerifier\(\)/g) ?? []
        assert.equal(resolveCalls.length, 1, 'Expected single resolveLicenseVerifier() call inside resolveLicenseVerifierWithKeyring')
    })
})

describe('Task 7: /admin/settings page and GovernanceSettingsClient UI contracts', () => {
    it('should protect /admin/settings with force-dynamic, requirePlatformAdminPage(), and governance:manage', () => {
        const page = readRepoFile('src/app/admin/(console)/settings/page.tsx')
        assert.match(page, /export const dynamic = ['"]force-dynamic['"]/)
        assert.match(page, /await requirePlatformAdminPage\(\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'governance:manage'\)/)
        assert.match(page, /notFound\(\)/)
        assert.match(page, /listPlatformAdmins\(\)/)
        assert.match(page, /listLicenseSigningKeys\(\)/)
        assert.match(page, /GovernanceSettingsClient/)
    })

    it('should keep GovernanceSettingsClient secret-free, accessible, and AlertDialog-backed', () => {
        const client = readRepoFile('src/components/admin/GovernanceSettingsClient.tsx')
        assert.match(client, /'use client'/)
        assert.match(client, /export function GovernanceSettingsClient/)

        // No secrets, env access, or native confirm dialogs
        assert.doesNotMatch(client, /process\.env\./)
        assert.doesNotMatch(client, /SUPABASE_SERVICE_ROLE_KEY/)
        assert.doesNotMatch(client, /LICENSE_SIGNING_PRIVATE_KEY_PEM/)
        assert.doesNotMatch(client, /PLATFORM_ADMIN_EMAILS/)
        assert.doesNotMatch(client, /window\.confirm\(/)
        assert.doesNotMatch(client, /Date\.now\(\)/)
        assert.doesNotMatch(client, /new Date\(\)/)

        // Two tabs + key controls + minor hygiene fixes
        assert.match(client, /Admin Roles &amp; MFA/)
        assert.match(client, /License Key Rotation/)
        assert.match(client, /!adminsOverview\.tableAvailable && !adminsError/)
        assert.match(client, /!keysOverview\.tableAvailable && !keysError/)
        assert.match(client, /toast\.warning\(/)
        assert.match(client, /clearTimeout\(checklistTimerRef\.current\)/)
        assert.match(client, /clearTimeout\(fingerprintTimerRef\.current\)/)
        assert.match(client, /AlertDialog/)
        assert.match(client, /overflow-x-auto/)
        assert.match(client, /aria-label=/)
        assert.match(client, /Rollover Checklist|Copy Checklist/)
        assert.match(client, /private\\s\+key/i)
        assert.match(client, /timeZone:\s*'Asia\/Kolkata'/)
    })
})
