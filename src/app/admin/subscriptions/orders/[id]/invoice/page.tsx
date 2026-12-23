import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AlertCircle, ArrowLeft } from 'lucide-react'
import { getAdminOrderInvoice } from '@/actions/platform-admin'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { SubscriptionTaxInvoiceClient } from '@/components/admin/SubscriptionTaxInvoiceClient'
import { Button } from '@/components/ui/button'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Tax Invoice',
}

interface AdminOrderInvoicePageProps {
    params: Promise<{ id: string }>
}

export default async function AdminOrderInvoicePage({ params }: AdminOrderInvoicePageProps) {
    const admin = await requirePlatformAdminPage()
    if (!resolveAdminRolePermission(admin.role, 'subscriptions:read')) {
        notFound()
    }

    const { id } = await params
    const result = await getAdminOrderInvoice(id)
    const isEnvAllowlisted = admin.source === 'env'

    if (!result.success) {
        if (result.error === 'Invalid order ID' || result.error === 'Subscription order not found') {
            notFound()
        }

        const fallbackBackHref = isEnvAllowlisted ? '/admin/subscriptions' : '/admin'
        const fallbackBackLabel = isEnvAllowlisted ? 'Back to Subscriptions' : 'Back to Overview'

        return (
            <main className="min-h-screen bg-background px-4 py-12 text-foreground">
                <div className="mx-auto max-w-lg space-y-4">
                    <div
                        role="alert"
                        className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200"
                    >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                        <span>{result.error}</span>
                    </div>
                    <Button variant="outline" asChild>
                        <Link href={fallbackBackHref}>
                            <ArrowLeft className="mr-2 h-4 w-4" />
                            {fallbackBackLabel}
                        </Link>
                    </Button>
                </div>
            </main>
        )
    }

    const backHref = isEnvAllowlisted
        ? '/admin/subscriptions'
        : result.data.clinicId
          ? `/admin/clinics/${result.data.clinicId}`
          : '/admin'
    const backLabel = isEnvAllowlisted
        ? 'Back to Subscriptions'
        : result.data.clinicId
          ? 'Back to Clinic'
          : 'Back to Overview'

    return (
        <SubscriptionTaxInvoiceClient
            invoice={result.data}
            backHref={backHref}
            backLabel={backLabel}
        />
    )
}
