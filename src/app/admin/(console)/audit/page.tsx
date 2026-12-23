import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { listAdminAuditAndHealth } from '@/actions/saas-admin'
import { AuditHealthClient } from '@/components/admin/AuditHealthClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Audit & Health · SaaS Admin',
}

export default async function AdminAuditPage() {
    await requirePlatformAdminPage()
    const result = await listAdminAuditAndHealth({ page: 1, pageSize: 25 })

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                    Audit &amp; Health
                </h1>
                <p className="text-sm text-muted-foreground">
                    Live health diagnostics, cron execution history, immutable operator event log, and environment readiness checks.
                </p>
            </div>
            <AuditHealthClient
                initialData={
                    result.success
                        ? result.data
                        : {
                              auditLogs: [],
                              totalCount: 0,
                              page: 1,
                              pageSize: 25,
                              totalPages: 1,
                              envReadiness: [],
                              dbConnected: false,
                              dbPingMs: null,
                              keyPairStatus: { configured: false, matches: null },
                              statusDriftCount: 0,
                              recentCronRuns: [],
                          }
                }
                initialError={result.success ? null : result.error}
            />
        </div>
    )
}
