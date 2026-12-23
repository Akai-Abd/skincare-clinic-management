import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { listAdminAuditAndHealth } from '@/actions/saas-admin'
import { AuditHealthClient } from '@/components/admin/AuditHealthClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Audit & Health · SaaS Admin',
}

export default async function AdminAuditPage() {
    await requirePlatformAdminPage()
    const result = await listAdminAuditAndHealth()

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                    Audit &amp; Health
                </h1>
                <p className="text-sm text-muted-foreground">
                    Immutable operator event history and deployment environment readiness checks.
                </p>
            </div>
            <AuditHealthClient
                initialData={result.success ? result.data : { auditLogs: [], envReadiness: [] }}
                initialError={result.success ? null : result.error}
            />
        </div>
    )
}
