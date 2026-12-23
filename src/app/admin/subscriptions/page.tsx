import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { getAuthUser } from '@/lib/supabase/server'
import { isPlatformAdminEmail } from '@/lib/auth/platform-admin'
import { listPendingSubscriptionOrders } from '@/actions/platform-admin'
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
        <div className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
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
                                License Issuer Console
                            </h1>
                        </div>
                        <p className="text-sm text-slate-600">
                            Sign &amp; manage ECDSA P-256 license keys · Approve UPI orders, issue manual keys, transfer Subscription IDs, and audit history.
                        </p>
                    </div>
                    <div className="flex flex-col items-start gap-1.5 sm:items-end">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" />
                            Access Protected · Supabase Synced
                        </span>
                        <div className="text-xs text-slate-500">
                            Signed in as <span className="font-medium text-slate-700">{user.email}</span>
                        </div>
                    </div>
                </div>

                <SubscriptionAdminClient
                    initialData={
                        result.success
                            ? result.data
                            : { orders: [], licenses: [], clinics: [], plans: [] }
                    }
                    initialError={result.success ? null : result.error}
                    initialNowIso={renderedAtIso}
                />
            </div>
        </div>
    )
}
