export type PlatformAdminRole = 'super_admin' | 'billing_desk' | 'support'

export type AdminPermission =
    | 'overview:read'
    | 'clinics:read'
    | 'clinics:manage'
    | 'clinics:delete'
    | 'subscriptions:read'
    | 'subscriptions:approve'
    | 'licenses:issue'
    | 'licenses:revoke'
    | 'plans:manage'
    | 'coupons:manage'
    | 'audit:read'
    | 'analytics:read'
    | 'governance:manage'
    | 'keys:manage'
    | 'renewals:read'

export interface DbPlatformAdminRecord {
    role: PlatformAdminRole
    requireAal2: boolean
    isActive: boolean
}

export type ResolvedPlatformAdminAccess =
    | { allowed: false }
    | {
          allowed: true
          role: PlatformAdminRole
          requireAal2: boolean
          source: 'env' | 'db'
      }

const ROLE_PERMISSIONS: Readonly<Record<PlatformAdminRole, ReadonlySet<AdminPermission>>> = {
    super_admin: new Set<AdminPermission>([
        'overview:read',
        'clinics:read',
        'clinics:manage',
        'clinics:delete',
        'subscriptions:read',
        'subscriptions:approve',
        'licenses:issue',
        'licenses:revoke',
        'plans:manage',
        'coupons:manage',
        'audit:read',
        'analytics:read',
        'governance:manage',
        'keys:manage',
        'renewals:read',
    ]),
    billing_desk: new Set<AdminPermission>([
        'overview:read',
        'clinics:read',
        'subscriptions:read',
        'subscriptions:approve',
        'licenses:issue',
        'plans:manage',
        'coupons:manage',
        'analytics:read',
        'renewals:read',
    ]),
    support: new Set<AdminPermission>([
        'overview:read',
        'clinics:read',
        'subscriptions:read',
        'renewals:read',
        'audit:read',
    ]),
}

/**
 * Checks whether a platform admin role grants the requested operator permission.
 * Fails closed for unknown roles or permissions.
 */
export function resolveAdminRolePermission(
    role: PlatformAdminRole,
    action: AdminPermission,
): boolean {
    if (!Object.hasOwn(ROLE_PERMISSIONS, role)) {
        return false
    }
    return ROLE_PERMISSIONS[role].has(action)
}

/**
 * Checks whether an admin console navigation item should be visible for the operator's
 * effective role and env-allowlist status.
 */
export function canViewAdminNavItem(
    item: { permission: AdminPermission; requiresEnvAllowlist?: boolean },
    role: PlatformAdminRole,
    isEnvAllowlisted: boolean,
): boolean {
    return (!item.requiresEnvAllowlist || isEnvAllowlisted) && resolveAdminRolePermission(role, item.permission)
}

/**
 * Resolves effective platform admin access from the bootstrap env allowlist
 * (`PLATFORM_ADMIN_EMAILS`) and an optional DB `platform_admins` row.
 * Env-allowlisted admins always resolve as `super_admin` for bootstrap safety.
 */
export function resolvePlatformAdminAccess(params: {
    isEnvAllowlisted: boolean
    dbRecord?: DbPlatformAdminRecord | null
}): ResolvedPlatformAdminAccess {
    if (params.isEnvAllowlisted) {
        return {
            allowed: true,
            role: 'super_admin',
            requireAal2: params.dbRecord?.requireAal2 === true,
            source: 'env',
        }
    }

    if (params.dbRecord && params.dbRecord.isActive) {
        return {
            allowed: true,
            role: params.dbRecord.role,
            requireAal2: params.dbRecord.requireAal2 === true,
            source: 'db',
        }
    }

    return { allowed: false }
}

/**
 * Enforces MFA AAL2 verification when enabled for an operator account.
 */
export function evaluateAal2Requirement(params: {
    requireAal2: boolean
    aal?: string | null
    isDestructive: boolean
}): { ok: true } | { ok: false; error: string } {
    if (!params.requireAal2) {
        return { ok: true }
    }

    const normalizedAal = typeof params.aal === 'string' ? params.aal.trim().toLowerCase() : ''
    if (normalizedAal === 'aal2') {
        return { ok: true }
    }

    return {
        ok: false,
        error: params.isDestructive
            ? 'MFA verification (AAL2) is required before performing this destructive action.'
            : 'MFA verification (AAL2) is required for this operator account.',
    }
}
