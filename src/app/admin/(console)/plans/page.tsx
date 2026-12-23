import { notFound } from 'next/navigation'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { listAdminPlans } from '@/actions/saas-admin'
import { PlansAdminClient } from '@/components/admin/PlansAdminClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Plans & Pricing · SaaS Admin',
}

export default async function AdminPlansPage() {
    const admin = await requirePlatformAdminPage()
    if (!resolveAdminRolePermission(admin.role, 'plans:manage')) {
        notFound()
    }
    const result = await listAdminPlans()

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    Plans &amp; Pricing
                </h1>
                <p className="text-sm text-muted-foreground">
                    Configure public subscription tiers, GST rates, durations, quotas, and feature lists.
                </p>
            </div>
            <PlansAdminClient
                initialPlans={result.success ? result.data : []}
                initialError={result.success ? null : result.error}
            />
        </div>
    )
}
