import { notFound } from 'next/navigation'
import { ShieldCheck } from 'lucide-react'
import { getAuthUser } from '@/lib/supabase/server'
import { isPlatformAdminEmail } from '@/lib/auth/platform-admin'
import { listPendingSubscriptionOrders } from '@/actions/platform-admin'
import { AdminShell } from '@/components/admin/AdminShell'
import { SubscriptionAdminClient } from '@/components/admin/SubscriptionAdminClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'License Issuer Console',
}

export default async function AdminSubscriptionsPage() {
    const user = await getAuthUser()
    if (
        !user ||
        !user.email ||
        !user.email_confirmed_at ||
        !isPlatformAdminEmail(user.email, process.env.PLATFORM_ADMIN_EMAILS)
    ) {
        notFound()
    }

    const result = await listPendingSubscriptionOrders()
    const renderedAtIso = new Date().toISOString()

    return (
        <AdminShell adminEmail={user.email} role="super_admin" isEnvAllowlisted={true}>
            <div className="space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2.5">
                            <ShieldCheck className="h-6 w-6 text-teal-700 dark:text-teal-400" />
                            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                                License Issuer Console
                            </h1>
                        </div>
                        <p className="text-sm text-muted-foreground">
                            Sign &amp; manage ECDSA P-256 license keys · Approve UPI orders, issue manual keys, transfer Subscription IDs, and audit history.
                        </p>
                    </div>
                    <div className="flex flex-col items-start gap-1.5 sm:items-end">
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
                />
            </div>
        </AdminShell>
    )
}
