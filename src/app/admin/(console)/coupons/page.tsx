import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { listAdminCoupons } from '@/actions/saas-admin'
import { CouponsAdminClient } from '@/components/admin/CouponsAdminClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Coupons · SaaS Admin',
}

export default async function AdminCouponsPage() {
    await requirePlatformAdminPage()
    const result = await listAdminCoupons()

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                    Coupons &amp; Discounts
                </h1>
                <p className="text-sm text-muted-foreground">
                    Create, toggle, and track promo codes enforced server-side during subscription checkout.
                </p>
            </div>
            <CouponsAdminClient
                initialCoupons={result.success ? result.data : []}
                initialError={result.success ? null : result.error}
            />
        </div>
    )
}
