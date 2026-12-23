import { notFound } from 'next/navigation'
import {
    listLicenseSigningKeys,
    listPlatformAdmins,
    type LicenseSigningKeysOverviewDTO,
    type PlatformAdminsOverviewDTO,
} from '@/actions/admin-governance'
import { GovernanceSettingsClient } from '@/components/admin/GovernanceSettingsClient'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Governance & Keys · SaaS Admin',
}

export default async function AdminGovernanceSettingsPage() {
    const admin = await requirePlatformAdminPage()
    if (!resolveAdminRolePermission(admin.role, 'governance:manage')) {
        notFound()
    }

    const [adminsRes, keysRes] = await Promise.all([
        listPlatformAdmins(),
        listLicenseSigningKeys(),
    ])

    const fallbackAdmins: PlatformAdminsOverviewDTO = {
        envAdminCount: 0,
        currentOperator: {
            email: admin.email,
            role: admin.role,
            requireAal2: admin.requireAal2,
            aal: admin.aal,
            isEnvAllowlisted: false,
        },
        admins: [],
        tableAvailable: false,
    }

    const fallbackKeys: LicenseSigningKeysOverviewDTO = {
        configuredEnvKeyId: 'dpro-key-1',
        envKeyPairStatus: { configured: false, matches: null },
        keys: [],
        tableAvailable: false,
    }

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    Governance &amp; Keys
                </h1>
                <p className="text-sm text-muted-foreground">
                    Manage multi-admin operator roles, MFA (AAL2) enforcement, and ECDSA P-256 license key rotation.
                </p>
            </div>
            <GovernanceSettingsClient
                initialAdminsOverview={adminsRes.success ? adminsRes.data : fallbackAdmins}
                initialAdminsError={adminsRes.success ? null : adminsRes.error}
                initialKeysOverview={keysRes.success ? keysRes.data : fallbackKeys}
                initialKeysError={keysRes.success ? null : keysRes.error}
            />
        </div>
    )
}
