import { notFound } from 'next/navigation'
import { getAdminAnalyticsData, type AdminAnalyticsPayload } from '@/actions/admin-analytics'
import { AdminAnalyticsClient } from '@/components/admin/AdminAnalyticsClient'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { computeAdminAnalytics } from '@/lib/licensing/admin-analytics-schema'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Revenue & Analytics · SaaS Admin',
}

function emptyPayload(nowIso: string): AdminAnalyticsPayload {
    return {
        generatedAtIso: nowIso,
        analytics: computeAdminAnalytics({
            now: new Date(nowIso),
            monthsBack: 12,
            totalClinics: 0,
            orders: [],
            subscriptions: [],
            plans: [],
            coupons: [],
        }),
        warnings: [],
        hasTruncatedData: false,
    }
}

export default async function AdminAnalyticsPage() {
    const admin = await requirePlatformAdminPage()
    if (!resolveAdminRolePermission(admin.role, 'analytics:read')) {
        notFound()
    }

    const initialNowIso = new Date().toISOString()
    const result = await getAdminAnalyticsData(12)

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    Revenue &amp; Growth Analytics
                </h1>
                <p className="text-sm text-muted-foreground">
                    Currency-separated MRR, conversion, coupon attribution, plan performance, and monthly GST filing exports.
                </p>
            </div>
            <AdminAnalyticsClient
                initialData={result.success ? result.data : emptyPayload(initialNowIso)}
                initialError={result.success ? null : result.error}
                initialNowIso={result.success ? result.data.generatedAtIso : initialNowIso}
            />
        </div>
    )
}
