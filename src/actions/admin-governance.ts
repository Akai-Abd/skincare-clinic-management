'use server'

import { createHash, createPrivateKey, createPublicKey, timingSafeEqual } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAuditEvent } from '@/lib/audit'
import { isMissingRelationError } from '@/lib/auth/admin-query-helpers'
import { evaluateAal2Requirement, type PlatformAdminRole } from '@/lib/auth/admin-rbac'
import { isPlatformAdminEmail } from '@/lib/auth/platform-admin'
import { requirePlatformAdminAction } from '@/lib/auth/require-platform-admin'
import { checkEcdsaKeyPairMatch } from '@/lib/licensing/key-pair-check'
import {
    registerPublicKeySchema,
    updateKeyStatusSchema,
    upsertPlatformAdminSchema,
    type UpdateKeyStatusInput,
    type UpsertPlatformAdminInput,
} from '@/lib/licensing/saas-admin-schema'

const DEFAULT_LICENSE_KEY_ID = 'dpro-key-1'

const uuidSchema = z.string().trim().uuid('Invalid admin ID')
const initialKeyStatusSchema = z.enum(['active', 'retiring']).default('active')

type ActionResult<T> = { success: true; data: T } | { success: false; error: string }

export interface PlatformAdminRowDTO {
    id: string
    email: string
    role: PlatformAdminRole
    requireAal2: boolean
    isActive: boolean
    notes: string
    createdByEmail: string | null
    createdAt: string
    updatedAt: string
}

export interface PlatformAdminsOverviewDTO {
    envAdminCount: number
    currentOperator: {
        email: string
        role: PlatformAdminRole
        requireAal2: boolean
        aal: string | null
        isEnvAllowlisted: boolean
    }
    admins: PlatformAdminRowDTO[]
    tableAvailable: boolean
}

export interface LicenseSigningKeyDTO {
    keyId: string
    label: string
    status: 'active' | 'retiring' | 'retired'
    publicKeyPem: string
    fingerprintSha256: string
    isCurrentlyEnvSigningKey: boolean
    isEnvFallbackKey: boolean
    createdByEmail: string | null
    createdAt: string
    retiredAt: string | null
}

export interface LicenseSigningKeysOverviewDTO {
    configuredEnvKeyId: string
    envKeyPairStatus: { configured: boolean; matches: boolean | null }
    keys: LicenseSigningKeyDTO[]
    tableAvailable: boolean
}

export interface RegisterLicenseSigningKeyInput {
    keyId: string
    publicKeyPem: string
    label?: string
    status?: 'active' | 'retiring'
}

function logGovernanceError(event: string, code?: string | null): void {
    console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
}

function normalizePemEnv(raw: string | undefined): string {
    if (!raw) return ''
    return raw.trim().replace(/\\n/g, '\n')
}

function countEnvAdminEmails(rawAllowlist: string | undefined): number {
    if (typeof rawAllowlist !== 'string') return 0
    return new Set(
        rawAllowlist
            .split(',')
            .map((entry) => entry.trim().toLowerCase())
            .filter((entry) => entry.length > 0),
    ).size
}

function isPlatformAdminRoleValue(value: unknown): value is PlatformAdminRole {
    return value === 'super_admin' || value === 'billing_desk' || value === 'support'
}

function isKeyStatusValue(value: unknown): value is 'active' | 'retiring' | 'retired' {
    return value === 'active' || value === 'retiring' || value === 'retired'
}

function mapPlatformAdminRow(row: Record<string, unknown>): PlatformAdminRowDTO {
    return {
        id: String(row.id),
        email: String(row.email),
        role: isPlatformAdminRoleValue(row.role) ? row.role : 'support',
        requireAal2: row.require_aal2 === true,
        isActive: row.is_active === true,
        notes: typeof row.notes === 'string' ? row.notes : '',
        createdByEmail: typeof row.created_by_email === 'string' ? row.created_by_email : null,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
    }
}

function deriveSpkiDerFromPublicPem(rawPem: string): Buffer | null {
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

function deriveSpkiDerFromPrivatePem(rawPem: string): Buffer | null {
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

function buffersEqualSafe(left: Buffer | null, right: Buffer | null): boolean {
    if (!left || !right || left.length !== right.length) {
        return false
    }
    return timingSafeEqual(left, right)
}

function parseAndNormalizeEcdsaP256PublicKey(
    rawPem: string,
):
    | { ok: true; spkiPem: string; spkiDer: Buffer; fingerprintSha256: string }
    | { ok: false; error: string } {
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

function mapLicenseSigningKeyRow(
    row: Record<string, unknown>,
    envSigningSpkiDer: Buffer | null,
    envFallbackSpkiDer: Buffer | null,
): LicenseSigningKeyDTO {
    const publicKeyPem =
        typeof row.public_key_pem === 'string' ? normalizePemEnv(row.public_key_pem) : ''
    const rowSpkiDer = deriveSpkiDerFromPublicPem(publicKeyPem)
    const fingerprintSha256 = rowSpkiDer
        ? createHash('sha256').update(rowSpkiDer).digest('hex').toUpperCase()
        : ''

    return {
        keyId: String(row.key_id),
        label: typeof row.label === 'string' ? row.label : '',
        status: isKeyStatusValue(row.status) ? row.status : 'retired',
        publicKeyPem,
        fingerprintSha256,
        isCurrentlyEnvSigningKey: buffersEqualSafe(rowSpkiDer, envSigningSpkiDer),
        isEnvFallbackKey: buffersEqualSafe(rowSpkiDer, envFallbackSpkiDer),
        createdByEmail: typeof row.created_by_email === 'string' ? row.created_by_email : null,
        createdAt: String(row.created_at),
        retiredAt: typeof row.retired_at === 'string' ? row.retired_at : null,
    }
}

/**
 * Lists DB-managed platform admin operators along with the env bootstrap count
 * (never exposing raw `PLATFORM_ADMIN_EMAILS` entries) and caller session AAL level.
 */
export async function listPlatformAdmins(): Promise<ActionResult<PlatformAdminsOverviewDTO>> {
    const guard = await requirePlatformAdminAction('governance:manage')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const { context } = guard
    const envAdminCount = countEnvAdminEmails(process.env.PLATFORM_ADMIN_EMAILS)
    const isEnvAllowlisted = isPlatformAdminEmail(context.email, process.env.PLATFORM_ADMIN_EMAILS)

    const { data, error } = await context.serviceSupabase
        .from('platform_admins')
        .select('id, email, role, require_aal2, is_active, notes, created_by_email, created_at, updated_at')
        .order('created_at', { ascending: true })

    if (error) {
        if (isMissingRelationError(error)) {
            return {
                success: true,
                data: {
                    envAdminCount,
                    currentOperator: {
                        email: context.email,
                        role: context.role,
                        requireAal2: context.requireAal2,
                        aal: context.aal,
                        isEnvAllowlisted,
                    },
                    admins: [],
                    tableAvailable: false,
                },
            }
        }
        logGovernanceError('platform_admins_list_failed', error.code)
        return { success: false, error: 'Unable to load platform admin roster' }
    }

    return {
        success: true,
        data: {
            envAdminCount,
            currentOperator: {
                email: context.email,
                role: context.role,
                requireAal2: context.requireAal2,
                aal: context.aal,
                isEnvAllowlisted,
            },
            admins: (data ?? []).map((row) => mapPlatformAdminRow(row as Record<string, unknown>)),
            tableAvailable: true,
        },
    }
}

/**
 * Creates or updates a DB-managed platform admin record.
 * Prevents self-lockout (demoting/deactivating a DB-only caller or enabling AAL2
 * on the caller's own account while still signed in at AAL1).
 */
export async function upsertPlatformAdmin(
    raw: UpsertPlatformAdminInput,
): Promise<ActionResult<PlatformAdminRowDTO>> {
    const guard = await requirePlatformAdminAction('governance:manage')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsed = upsertPlatformAdminSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false,
            error: parsed.error.issues[0]?.message ?? 'Invalid platform admin details',
        }
    }

    const { context } = guard
    const input = parsed.data
    const callerIsEnvAllowlisted = isPlatformAdminEmail(
        context.email,
        process.env.PLATFORM_ADMIN_EMAILS,
    )
    const callerIsAal2 =
        typeof context.aal === 'string' && context.aal.trim().toLowerCase() === 'aal2'

    let existingEmail: string | null = null
    if (input.id) {
        const { data: existing, error: lookupError } = await context.serviceSupabase
            .from('platform_admins')
            .select('id, email')
            .eq('id', input.id)
            .maybeSingle()

        if (lookupError) {
            if (isMissingRelationError(lookupError)) {
                return {
                    success: false,
                    error: 'Governance table is not available yet. Apply migration 20261244 first.',
                }
            }
            logGovernanceError('platform_admin_lookup_failed', lookupError.code)
            return { success: false, error: 'Unable to verify existing admin record' }
        }
        if (!existing) {
            return { success: false, error: 'Platform admin record was not found' }
        }
        existingEmail = String(existing.email).trim().toLowerCase()
    }

    const targetsSelf =
        input.email === context.email || (existingEmail !== null && existingEmail === context.email)

    if (targetsSelf) {
        if (input.requireAal2 && !callerIsAal2) {
            return {
                success: false,
                error: 'Complete MFA verification (AAL2) before requiring AAL2 on your own account.',
            }
        }
        if (!callerIsEnvAllowlisted && (!input.isActive || input.role !== 'super_admin')) {
            return {
                success: false,
                error: 'You cannot deactivate or demote your own super_admin account.',
            }
        }
    }

    const notesValue = input.notes?.trim() ? input.notes.trim() : null

    const mutation = input.id
        ? context.serviceSupabase
              .from('platform_admins')
              .update({
                  email: input.email,
                  role: input.role,
                  require_aal2: input.requireAal2,
                  is_active: input.isActive,
                  notes: notesValue,
              })
              .eq('id', input.id)
        : context.serviceSupabase.from('platform_admins').upsert(
              {
                  email: input.email,
                  role: input.role,
                  require_aal2: input.requireAal2,
                  is_active: input.isActive,
                  notes: notesValue,
                  created_by_email: context.email,
              },
              { onConflict: 'email' },
          )

    const { data: saved, error: saveError } = await mutation
        .select('id, email, role, require_aal2, is_active, notes, created_by_email, created_at, updated_at')
        .single()

    if (saveError || !saved) {
        if (saveError && isMissingRelationError(saveError)) {
            return {
                success: false,
                error: 'Governance table is not available yet. Apply migration 20261244 first.',
            }
        }
        if (saveError?.code === '23505') {
            return { success: false, error: 'An admin record already exists for that email address' }
        }
        logGovernanceError('platform_admin_upsert_failed', saveError?.code)
        return { success: false, error: 'Unable to save platform admin record' }
    }

    const dto = mapPlatformAdminRow(saved as Record<string, unknown>)

    await logAuditEvent(context.serviceSupabase, {
        clinicId: null,
        actorUserId: context.userId,
        action: input.id ? 'update' : 'create',
        resourceType: 'platform_admin',
        resourceId: dto.id,
        metadata: {
            role: dto.role,
            require_aal2: dto.requireAal2,
            is_active: dto.isActive,
            has_notes: Boolean(dto.notes),
        },
    })

    revalidatePath('/admin/settings')

    return { success: true, data: dto }
}

/**
 * Permanently removes a DB-managed platform admin row.
 * Requires step-up MFA (`aal2`) and blocks self-removal for DB-only operators.
 */
export async function removePlatformAdmin(
    id: string,
): Promise<ActionResult<{ id: string }>> {
    const guard = await requirePlatformAdminAction('governance:manage', { requireStepUp: true })
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsedId = uuidSchema.safeParse(id)
    if (!parsedId.success) {
        return { success: false, error: parsedId.error.issues[0]?.message ?? 'Invalid admin ID' }
    }

    const { context } = guard
    const { data: existing, error: lookupError } = await context.serviceSupabase
        .from('platform_admins')
        .select('id, email, role, is_active')
        .eq('id', parsedId.data)
        .maybeSingle()

    if (lookupError) {
        if (isMissingRelationError(lookupError)) {
            return {
                success: false,
                error: 'Governance table is not available yet. Apply migration 20261244 first.',
            }
        }
        logGovernanceError('platform_admin_delete_lookup_failed', lookupError.code)
        return { success: false, error: 'Unable to verify admin record before removal' }
    }
    if (!existing) {
        return { success: false, error: 'Platform admin record was not found' }
    }

    const callerIsEnvAllowlisted = isPlatformAdminEmail(
        context.email,
        process.env.PLATFORM_ADMIN_EMAILS,
    )
    const targetEmail = String(existing.email).trim().toLowerCase()
    if (targetEmail === context.email && !callerIsEnvAllowlisted) {
        return {
            success: false,
            error: 'You cannot remove your own active super_admin account.',
        }
    }

    const { error: deleteError } = await context.serviceSupabase
        .from('platform_admins')
        .delete()
        .eq('id', parsedId.data)

    if (deleteError) {
        logGovernanceError('platform_admin_delete_failed', deleteError.code)
        return { success: false, error: 'Unable to remove platform admin record' }
    }

    await logAuditEvent(context.serviceSupabase, {
        clinicId: null,
        actorUserId: context.userId,
        action: 'delete',
        resourceType: 'platform_admin',
        resourceId: parsedId.data,
        metadata: {
            role: isPlatformAdminRoleValue(existing.role) ? existing.role : null,
            was_active: existing.is_active === true,
        },
    })

    revalidatePath('/admin/settings')

    return { success: true, data: { id: parsedId.data } }
}

/**
 * Lists the ECDSA P-256 public keyring alongside boolean match indicators against
 * configured env signing/fallback keys. Never returns private key material.
 */
export async function listLicenseSigningKeys(): Promise<
    ActionResult<LicenseSigningKeysOverviewDTO>
> {
    const guard = await requirePlatformAdminAction('keys:manage')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const configuredEnvKeyId = process.env.LICENSE_KEY_ID?.trim() || DEFAULT_LICENSE_KEY_ID
    const envPrivatePem = normalizePemEnv(process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM)
    const envPublicPem = normalizePemEnv(process.env.LICENSE_SIGNING_PUBLIC_KEY_PEM)
    const envKeyPairStatus = checkEcdsaKeyPairMatch(envPrivatePem, envPublicPem)
    const envSigningSpkiDer = deriveSpkiDerFromPrivatePem(envPrivatePem)
    const envFallbackSpkiDer = deriveSpkiDerFromPublicPem(envPublicPem)

    const { data, error } = await guard.context.serviceSupabase
        .from('license_signing_keys')
        .select('key_id, public_key_pem, status, label, created_by_email, created_at, retired_at')
        .order('created_at', { ascending: false })

    if (error) {
        if (isMissingRelationError(error)) {
            return {
                success: true,
                data: {
                    configuredEnvKeyId,
                    envKeyPairStatus,
                    keys: [],
                    tableAvailable: false,
                },
            }
        }
        logGovernanceError('license_keys_list_failed', error.code)
        return { success: false, error: 'Unable to load license signing keyring' }
    }

    return {
        success: true,
        data: {
            configuredEnvKeyId,
            envKeyPairStatus,
            keys: (data ?? []).map((row) =>
                mapLicenseSigningKeyRow(
                    row as Record<string, unknown>,
                    envSigningSpkiDer,
                    envFallbackSpkiDer,
                ),
            ),
            tableAvailable: true,
        },
    }
}

/**
 * Registers a verified ECDSA P-256 SPKI public key into the rotation keyring.
 * Strictly rejects private key PEMs, RSA/non-P-256 curves, and malformed inputs.
 */
export async function registerLicenseSigningKey(
    raw: RegisterLicenseSigningKeyInput,
): Promise<ActionResult<LicenseSigningKeyDTO>> {
    const guard = await requirePlatformAdminAction('keys:manage')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsed = registerPublicKeySchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false,
            error: parsed.error.issues[0]?.message ?? 'Invalid public key details',
        }
    }

    const parsedStatus = initialKeyStatusSchema.safeParse(raw?.status)
    if (!parsedStatus.success) {
        return {
            success: false,
            error: 'New signing keys must be registered as active or retiring.',
        }
    }

    const keyCheck = parseAndNormalizeEcdsaP256PublicKey(parsed.data.publicKeyPem)
    if (!keyCheck.ok) {
        return { success: false, error: keyCheck.error }
    }

    const { context } = guard
    const { data: inserted, error: insertError } = await context.serviceSupabase
        .from('license_signing_keys')
        .insert({
            key_id: parsed.data.keyId,
            public_key_pem: keyCheck.spkiPem,
            status: parsedStatus.data,
            label: parsed.data.label ?? '',
            created_by_email: context.email,
        })
        .select('key_id, public_key_pem, status, label, created_by_email, created_at, retired_at')
        .single()

    if (insertError || !inserted) {
        if (insertError && isMissingRelationError(insertError)) {
            return {
                success: false,
                error: 'Key rotation table is not available yet. Apply migration 20261244 first.',
            }
        }
        if (insertError?.code === '23505') {
            return {
                success: false,
                error: 'A key with this key ID is already registered. Choose a new key ID.',
            }
        }
        logGovernanceError('license_key_register_failed', insertError?.code)
        return { success: false, error: 'Unable to register public key' }
    }

    const envSigningSpkiDer = deriveSpkiDerFromPrivatePem(
        normalizePemEnv(process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM),
    )
    const envFallbackSpkiDer = deriveSpkiDerFromPublicPem(
        normalizePemEnv(process.env.LICENSE_SIGNING_PUBLIC_KEY_PEM),
    )
    const dto = mapLicenseSigningKeyRow(
        inserted as Record<string, unknown>,
        envSigningSpkiDer,
        envFallbackSpkiDer,
    )

    await logAuditEvent(context.serviceSupabase, {
        clinicId: null,
        actorUserId: context.userId,
        action: 'create',
        resourceType: 'license_signing_key',
        resourceId: dto.keyId,
        metadata: {
            key_id: dto.keyId,
            status: dto.status,
            fingerprint_prefix: dto.fingerprintSha256.slice(0, 12),
            matches_env_signing_key: dto.isCurrentlyEnvSigningKey,
        },
    })

    revalidatePath('/admin/settings')

    return { success: true, data: dto }
}

/**
 * Transitions a registered license public key through `active -> retiring -> retired`.
 * Retiring a key is terminal and requires step-up MFA (`aal2`).
 */
export async function updateLicenseSigningKeyStatus(
    raw: UpdateKeyStatusInput,
): Promise<ActionResult<LicenseSigningKeyDTO>> {
    const guard = await requirePlatformAdminAction('keys:manage')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsed = updateKeyStatusSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false,
            error: parsed.error.issues[0]?.message ?? 'Invalid key status update',
        }
    }

    const { context } = guard

    if (parsed.data.status === 'retired') {
        const stepUpCheck = evaluateAal2Requirement({
            requireAal2: true,
            aal: context.aal,
            isDestructive: true,
        })
        if (!stepUpCheck.ok) {
            return { success: false, error: stepUpCheck.error }
        }
    }

    const { data: existing, error: lookupError } = await context.serviceSupabase
        .from('license_signing_keys')
        .select('key_id, public_key_pem, status, label, created_by_email, created_at, retired_at')
        .eq('key_id', parsed.data.keyId)
        .maybeSingle()

    if (lookupError) {
        if (isMissingRelationError(lookupError)) {
            return {
                success: false,
                error: 'Key rotation table is not available yet. Apply migration 20261244 first.',
            }
        }
        logGovernanceError('license_key_status_lookup_failed', lookupError.code)
        return { success: false, error: 'Unable to verify existing signing key' }
    }
    if (!existing) {
        return { success: false, error: 'Signing key was not found' }
    }

    const previousStatus = isKeyStatusValue(existing.status) ? existing.status : 'retired'
    if (previousStatus === 'retired' && parsed.data.status !== 'retired') {
        return {
            success: false,
            error: 'Retired keys cannot be reactivated. Register a new key ID instead.',
        }
    }

    const envSigningSpkiDer = deriveSpkiDerFromPrivatePem(
        normalizePemEnv(process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM),
    )
    const envFallbackSpkiDer = deriveSpkiDerFromPublicPem(
        normalizePemEnv(process.env.LICENSE_SIGNING_PUBLIC_KEY_PEM),
    )

    if (previousStatus === parsed.data.status) {
        return {
            success: true,
            data: mapLicenseSigningKeyRow(
                existing as Record<string, unknown>,
                envSigningSpkiDer,
                envFallbackSpkiDer,
            ),
        }
    }

    const updateFields: { status: 'active' | 'retiring' | 'retired'; retired_at?: string | null } = {
        status: parsed.data.status,
    }
    if (parsed.data.status === 'retired') {
        updateFields.retired_at = new Date().toISOString()
    }

    let updateQuery = context.serviceSupabase
        .from('license_signing_keys')
        .update(updateFields)
        .eq('key_id', parsed.data.keyId)

    if (parsed.data.status !== 'retired') {
        updateQuery = updateQuery.neq('status', 'retired')
    }

    const { data: updated, error: updateError } = await updateQuery
        .select('key_id, public_key_pem, status, label, created_by_email, created_at, retired_at')
        .maybeSingle()

    if (updateError) {
        logGovernanceError('license_key_status_update_failed', updateError.code)
        return { success: false, error: 'Unable to update signing key status' }
    }
    if (!updated) {
        return {
            success: false,
            error: 'Signing key status changed concurrently. Retired keys cannot be reactivated.',
        }
    }

    const dto = mapLicenseSigningKeyRow(
        updated as Record<string, unknown>,
        envSigningSpkiDer,
        envFallbackSpkiDer,
    )

    await logAuditEvent(context.serviceSupabase, {
        clinicId: null,
        actorUserId: context.userId,
        action: 'update',
        resourceType: 'license_signing_key',
        resourceId: dto.keyId,
        metadata: {
            key_id: dto.keyId,
            previous_status: previousStatus,
            status: dto.status,
        },
    })

    revalidatePath('/admin/settings')

    return { success: true, data: dto }
}
