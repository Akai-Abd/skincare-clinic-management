export const CLINIC_ROLES = [
    'clinic_owner',
    'clinic_admin',
    'doctor',
    'nurse',
    'medical_assistant',
    'receptionist',
    'pharmacist',
    'lab_tech',
    'accountant',
] as const

export type ClinicRole = (typeof CLINIC_ROLES)[number]

export const ROLE_LABELS: Record<ClinicRole, string> = {
    clinic_owner: 'Hospital Owner',
    clinic_admin: 'Hospital Admin',
    doctor: 'Doctor / Provider',
    nurse: 'Nurse',
    medical_assistant: 'Medical Assistant',
    receptionist: 'Receptionist',
    pharmacist: 'Pharmacist',
    lab_tech: 'Lab Technician',
    accountant: 'Accountant',
}

export const PERMISSION_KEYS = [
    'clinic:manage',
    'staff:manage',
    'patients:read',
    'patients:write',
    'patients:delete',
    'appointments:read',
    'appointments:write',
    'queue:manage',
    'encounters:read',
    'encounters:write',
    'encounters:sign',
    'encounters:confidential',
    'vitals:write',
    'prescriptions:read',
    'prescriptions:issue',
    'orders:read',
    'orders:write',
    'orders:result',
    'treatments:read',
    'treatments:write',
    'inventory:read',
    'inventory:write',
    'consents:read',
    'consents:write',
    'billing:read',
    'billing:write',
    'analytics:read',
    'audit:read',
    'catalog:manage',
    'templates:manage',
    'custom_forms:manage',
    'portal:manage',
] as const

export type PermissionKey = (typeof PERMISSION_KEYS)[number]

const ALL_PERMISSIONS = new Set<PermissionKey>(PERMISSION_KEYS)

export const ROLE_PERMISSIONS: Record<ClinicRole, ReadonlySet<PermissionKey>> = {
    clinic_owner: ALL_PERMISSIONS,
    clinic_admin: new Set<PermissionKey>([
        'clinic:manage',
        'staff:manage',
        'patients:read',
        'patients:write',
        'patients:delete',
        'appointments:read',
        'appointments:write',
        'queue:manage',
        'encounters:read',
        'vitals:write',
        'prescriptions:read',
        'orders:read',
        'treatments:read',
        'inventory:read',
        'inventory:write',
        'consents:read',
        'consents:write',
        'billing:read',
        'billing:write',
        'analytics:read',
        'audit:read',
        'catalog:manage',
        'templates:manage',
        'custom_forms:manage',
        'portal:manage',
    ]),
    doctor: new Set<PermissionKey>([
        'patients:read',
        'patients:write',
        'appointments:read',
        'appointments:write',
        'queue:manage',
        'encounters:read',
        'encounters:write',
        'encounters:sign',
        'encounters:confidential',
        'vitals:write',
        'prescriptions:read',
        'prescriptions:issue',
        'orders:read',
        'orders:write',
        'orders:result',
        'treatments:read',
        'treatments:write',
        'inventory:read',
        'consents:read',
        'consents:write',
        'billing:read',
        'templates:manage',
        'custom_forms:manage',
    ]),
    nurse: new Set<PermissionKey>([
        'patients:read',
        'patients:write',
        'appointments:read',
        'appointments:write',
        'queue:manage',
        'encounters:read',
        'encounters:write',
        'vitals:write',
        'prescriptions:read',
        'orders:read',
        'orders:result',
        'treatments:read',
        'treatments:write',
        'inventory:read',
        'consents:read',
        'consents:write',
    ]),
    medical_assistant: new Set<PermissionKey>([
        'patients:read',
        'patients:write',
        'appointments:read',
        'appointments:write',
        'queue:manage',
        'encounters:read',
        'vitals:write',
        'prescriptions:read',
        'orders:read',
        'treatments:read',
        'consents:read',
        'consents:write',
    ]),
    receptionist: new Set<PermissionKey>([
        'patients:read',
        'patients:write',
        'appointments:read',
        'appointments:write',
        'queue:manage',
        'consents:read',
        'consents:write',
        'billing:read',
        'billing:write',
    ]),
    pharmacist: new Set<PermissionKey>([
        'patients:read',
        'prescriptions:read',
        'inventory:read',
        'inventory:write',
        'billing:read',
        'billing:write',
    ]),
    lab_tech: new Set<PermissionKey>([
        'patients:read',
        'orders:read',
        'orders:result',
    ]),
    accountant: new Set<PermissionKey>([
        'patients:read',
        'inventory:read',
        'billing:read',
        'billing:write',
        'analytics:read',
    ]),
}

export const ROLE_HOME_ROUTES: Record<ClinicRole, string> = {
    clinic_owner: '/dashboard',
    clinic_admin: '/dashboard',
    doctor: '/dashboard',
    nurse: '/queue',
    medical_assistant: '/queue',
    receptionist: '/appointments',
    pharmacist: '/medicines',
    lab_tech: '/orders',
    accountant: '/billing',
}

export function getDefaultRouteForRole(role: ClinicRole): string {
    return ROLE_HOME_ROUTES[role] ?? '/dashboard'
}

export function resolvePermissions(
    role: ClinicRole,
    overrides?: Record<string, boolean> | null
): Set<PermissionKey> {
    const base = ROLE_PERMISSIONS[role] ?? new Set<PermissionKey>()
    const resolved = new Set<PermissionKey>(base)
    if (overrides) {
        for (const [key, allowed] of Object.entries(overrides)) {
            if ((PERMISSION_KEYS as readonly string[]).includes(key)) {
                const perm = key as PermissionKey
                if (allowed === true) resolved.add(perm)
                else if (allowed === false) resolved.delete(perm)
            }
        }
    }
    return resolved
}

export function hasPermission(
    role: ClinicRole,
    permission: PermissionKey,
    overrides?: Record<string, boolean> | null
): boolean {
    return resolvePermissions(role, overrides).has(permission)
}

export function isClinicRole(value: string): value is ClinicRole {
    return (CLINIC_ROLES as readonly string[]).includes(value)
}
