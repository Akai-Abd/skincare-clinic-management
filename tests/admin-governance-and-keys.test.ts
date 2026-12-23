import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createPublicKey, generateKeyPairSync } from 'node:crypto'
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
import { checkEcdsaKeyPairMatch } from '../src/lib/licensing/key-pair-check.ts'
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

        // Real ECDSA P-256 public key validation via node:crypto + terminal retired guard
        assert.match(src, /createPublicKey\(normalized\)/)
        assert.match(src, /asymmetricKeyType !== 'ec'/)
        assert.match(src, /namedCurve !== 'prime256v1'/)
        assert.match(src, /timingSafeEqual\(/)
        assert.match(src, /checkEcdsaKeyPairMatch\(/)
        assert.match(src, /Retired keys cannot be reactivated/)
        assert.match(src, /\.neq\('status',\s*'retired'\)/)

        // Missing-relation graceful fallback, audit events, and revalidation
        assert.match(src, /isMissingRelationError\(/)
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

    it('should match P-256 key pairs accurately and reject P-384 and RSA keys', () => {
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

        const p256Obj = createPublicKey(p256.publicKey)
        const p384Obj = createPublicKey(p384.publicKey)
        const rsaObj = createPublicKey(rsa.publicKey)
        assert.equal(p256Obj.asymmetricKeyType, 'ec')
        assert.equal(p256Obj.asymmetricKeyDetails?.namedCurve, 'prime256v1')
        assert.notEqual(p384Obj.asymmetricKeyDetails?.namedCurve, 'prime256v1')
        assert.notEqual(rsaObj.asymmetricKeyType, 'ec')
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

    it('should wire resolveLicenseVerifierWithKeyring into src/actions/subscriptions.ts cleanly', () => {
        const src = readRepoFile('src/actions/subscriptions.ts')
        assert.doesNotMatch(src, /export function /)
        assert.doesNotMatch(src, /export const /)

        // Preserves existing Phase 4 contracts
        assert.match(src, /LICENSE_VERIFIER_MODE/)
        assert.match(src, /LICENSE_SIGNING_PUBLIC_KEY_PEM/)
        assert.match(src, /createLocalLicenseVerifier\(/)

        // Adds rotation-aware keyring loader
        assert.match(src, /async function resolveLicenseVerifierWithKeyring\(/)
        assert.match(src, /await resolveLicenseVerifierWithKeyring\(serviceSupabase\)/)
        assert.match(src, /\.from\('license_signing_keys'\)/)
        assert.match(src, /\.in\('status',\s*\['active',\s*'retiring',\s*'retired'\]\)/)
        assert.match(src, /isMissingRelationError\(error\)/)
        assert.match(src, /envPublicKeyPem && !seenKeyIds\.has\(envKeyId\)/)
        assert.match(src, /createKeyringLicenseVerifier\(keyring\)/)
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

        // Two tabs + key controls
        assert.match(client, /Admin Roles &amp; MFA/)
        assert.match(client, /License Key Rotation/)
        assert.match(client, /AlertDialog/)
        assert.match(client, /overflow-x-auto/)
        assert.match(client, /aria-label=/)
        assert.match(client, /Rollover Checklist|Copy Checklist/)
        assert.match(client, /private\\s\+key/i)
        assert.match(client, /timeZone:\s*'Asia\/Kolkata'/)
    })
})
