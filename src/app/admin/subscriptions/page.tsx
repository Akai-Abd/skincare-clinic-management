import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { getAuthUser } from '@/lib/supabase/server'
import { isPlatformAdminEmail } from '@/lib/auth/platform-admin'
import { listPendingSubscriptionOrders } from '@/actions/platform-admin'
import { SubscriptionAdminClient } from '@/components/admin/SubscriptionAdminClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Subscription Approvals',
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
        <div className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                        <Link
                            href="/dashboard"
                            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
                        >
                            <ArrowLeft className="h-4 w-4" />
                            Back to dashboard
                        </Link>
                        <div className="flex items-center gap-2.5">
                            <ShieldCheck className="h-6 w-6 text-teal-700" />
                            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                                Platform Subscription Approvals
                            </h1>
                        </div>
                        <p className="text-sm text-slate-600">
                            Verify direct UPI/UTR payments, issue ECDSA-signed license keys, and manage active clinic licenses.
                        </p>
                    </div>
                    <div className="text-xs text-slate-500">
                        Signed in as <span className="font-medium text-slate-700">{user.email}</span>
                    </div>
                </div>

                <SubscriptionAdminClient
                    initialData={result.success ? result.data : { orders: [], licenses: [] }}
                    initialError={result.success ? null : result.error}
                    initialNowIso={renderedAtIso}
                />
            </div>
        </div>
    )
}
