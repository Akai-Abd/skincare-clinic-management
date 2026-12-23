import { notFound } from 'next/navigation'
import { getAdminRenewalsAndRadar, type AdminRenewalsAndRadarData } from '@/actions/admin-renewals'
import { RenewalsRadarClient } from '@/components/admin/RenewalsRadarClient'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Renewals & Radar · SaaS Admin',
}

function emptyData(nowIso: string): AdminRenewalsAndRadarData {
    return {
        generatedAtIso: nowIso,
        renewals: [],
        radar: [],
        bucketCounts: {
            grace_read_only: 0,
            expired: 0,
            d1: 0,
            d3: 0,
            d7: 0,
            d14: 0,
        },
        signalCounts: {
            no_subscription: 0,
            no_specialty: 0,
            unaccepted_invites: 0,
            zero_staff_besides_owner: 0,
            zero_patients: 0,
        },
        patientsCheckTruncated: false,
        patientsCheckSkippedCount: 0,
        warnings: [],
    }
}

export default async function AdminRenewalsPage() {
    const admin = await requirePlatformAdminPage()
    if (!resolveAdminRolePermission(admin.role, 'renewals:read')) {
        notFound()
    }

    const initialNowIso = new Date().toISOString()
    const result = await getAdminRenewalsAndRadar()
    const canMarkReminded = resolveAdminRolePermission(admin.role, 'clinics:manage')

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    Renewals &amp; Onboarding Radar
                </h1>
                <p className="text-sm text-muted-foreground">
                    Prioritized dunning queue for grace, expired, and upcoming renewals alongside stuck-hospital onboarding signals.
                </p>
            </div>
            <RenewalsRadarClient
                initialData={result.success ? result.data : emptyData(initialNowIso)}
                initialError={result.success ? null : result.error}
                initialNowIso={result.success ? result.data.generatedAtIso : initialNowIso}
                canMarkReminded={canMarkReminded}
            />
        </div>
    )
}
