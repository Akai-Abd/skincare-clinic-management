import Link from 'next/link'
import { AlertCircle, ArrowLeft, ShieldAlert } from 'lucide-react'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { getClinicSubscriptionSummary } from '@/actions/subscriptions'
import { SubscriptionManager } from '@/components/settings/SubscriptionManager'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export const dynamic = 'force-dynamic'

export default async function SubscriptionSettingsPage({
    searchParams,
}: {
    searchParams?: Promise<{ plan?: string; coupon?: string }>
}) {
    const params = (await searchParams) ?? {}
    const initialPlanSlug = typeof params.plan === 'string' ? params.plan : undefined
    const initialCouponCode = typeof params.coupon === 'string' ? params.coupon : undefined
    const ctx = await getActiveClinicContext()

    if (!ctx || !ctx.permissions.has('clinic:manage')) {
        return (
            <div className="max-w-xl py-8">
                <Card role="alert">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <ShieldAlert className="h-5 w-5 text-destructive" />
                            Access Restricted
                        </CardTitle>
                        <CardDescription>
                            Only hospital owners and administrators can manage subscriptions, UPI payments, and license keys.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <Button variant="outline" asChild>
                            <Link href="/settings">
                                <ArrowLeft className="mr-2 h-4 w-4" />
                                Back to Settings
                            </Link>
                        </Button>
                    </CardContent>
                </Card>
            </div>
        )
    }

    const summary = await getClinicSubscriptionSummary()

    if (!summary.success) {
        return (
            <div className="max-w-xl py-8">
                <Card role="alert">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <AlertCircle className="h-5 w-5 text-destructive" />
                            Unable to Load Subscription
                        </CardTitle>
                        <CardDescription>{summary.error}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <Button variant="outline" asChild>
                            <Link href="/settings">
                                <ArrowLeft className="mr-2 h-4 w-4" />
                                Back to Settings
                            </Link>
                        </Button>
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <div>
                <Button variant="ghost" size="sm" asChild className="-ml-2">
                    <Link href="/settings">
                        <ArrowLeft className="mr-1.5 h-4 w-4" />
                        Back to Settings
                    </Link>
                </Button>
            </div>
            <SubscriptionManager
                initialSummary={summary.data}
                initialPlanSlug={initialPlanSlug}
                initialCouponCode={initialCouponCode}
            />
        </div>
    )
}
