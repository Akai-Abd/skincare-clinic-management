import { ShieldCheck } from 'lucide-react'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { listPendingSubscriptionOrders } from '@/actions/platform-admin'
import { AdminShell } from '@/components/admin/AdminShell'
import { SubscriptionAdminClient } from '@/components/admin/SubscriptionAdminClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'License Issuer Console',
}

export default async function AdminSubscriptionsPage() {
    const admin = await requirePlatformAdminPage('subscriptions:read')

    const result = await listPendingSubscriptionOrders()
    const renderedAtIso = new Date().toISOString()

    return (
        <AdminShell
            adminEmail={admin.email}
            role={admin.role}
            isEnvAllowlisted={admin.source === 'env'}
        >
            <div className="space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2.5">
                            <ShieldCheck className="h-6 w-6 shrink-0 text-teal-700 dark:text-teal-400" />
                            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                License Issuer Console
                            </h1>
                        </div>
                        <p className="text-sm text-muted-foreground">
                            Sign &amp; manage ECDSA P-256 license keys · Approve UPI orders, issue manual keys, transfer Subscription IDs, and audit history.
                        </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
                        <span className="inline-flex whitespace-nowrap items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" />
                            Access Protected · Supabase Synced
                        </span>
                    </div>
                </div>

                <SubscriptionAdminClient
                    initialData={
                        result.success
                            ? result.data
                            : {
                                  orders: [],
                                  licenses: [],
                                  clinics: [],
                                  plans: [],
                                  hasMoreOrders: false,
                                  hasMoreLicenses: false,
                              }
                    }
                    initialError={result.success ? null : result.error}
                    initialNowIso={renderedAtIso}
                    canApprove={resolveAdminRolePermission(admin.role, 'subscriptions:approve')}
                    canIssue={resolveAdminRolePermission(admin.role, 'licenses:issue')}
                    canRevoke={resolveAdminRolePermission(admin.role, 'licenses:revoke')}
                />
            </div>
        </AdminShell>
    )
}
