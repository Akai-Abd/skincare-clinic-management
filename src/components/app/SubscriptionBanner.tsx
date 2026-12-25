import Link from 'next/link'
import { AlertTriangle, Clock } from 'lucide-react'
import type { SubscriptionAccess } from '@/lib/licensing/subscription-policy'
import { cn } from '@/lib/utils'

export interface SubscriptionBannerProps {
    access: SubscriptionAccess
    canManageClinic: boolean
}

export function SubscriptionBanner({ access, canManageClinic }: SubscriptionBannerProps) {
    const isCritical =
        access.state === 'grace_read_only' ||
        access.state === 'expired' ||
        access.state === 'suspended'

    if (!access.shouldPromptRenewal || (!canManageClinic && !isCritical)) {
        return null
    }

    let message = 'Your hospital is on a trial plan. Activate a subscription to ensure uninterrupted service.'
    if (access.state === 'grace_read_only') {
        message = 'Subscription expired — grace read-only mode active. Clinical reads and CSV exports remain enabled.'
    } else if (access.state === 'expired') {
        message = 'Subscription expired — account is read-only. Clinical records and exports remain accessible.'
    } else if (access.state === 'suspended') {
        message = 'Subscription suspended — account is read-only. Contact support to restore full access.'
    } else if (access.daysRemaining !== null) {
        message =
            access.daysRemaining === 1
                ? 'Your subscription expires tomorrow. Renew now to avoid read-only mode.'
                : `Your subscription expires in ${access.daysRemaining} days. Renew soon to avoid read-only mode.`
    }

    return (
        <div
            role={isCritical ? 'alert' : 'status'}
            className={cn(
                'print:hidden flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b px-4 py-2 text-xs sm:text-sm',
                isCritical
                    ? 'bg-red-50 border-red-200 text-red-900 dark:bg-red-950/40 dark:border-red-900 dark:text-red-100'
                    : 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-100',
            )}
        >
            <div className="flex items-center gap-2 min-w-0">
                {isCritical ? (
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                ) : (
                    <Clock className="h-4 w-4 shrink-0" />
                )}
                <span className="truncate sm:whitespace-normal">{message}</span>
            </div>
            {canManageClinic ? (
                <Link
                    href="/settings/subscription"
                    className={cn(
                        'shrink-0 font-semibold underline underline-offset-2 whitespace-nowrap',
                        isCritical
                            ? 'text-red-900 hover:text-red-700 dark:text-red-100'
                            : 'text-amber-900 hover:text-amber-700 dark:text-amber-100',
                    )}
                >
                    Manage Subscription
                </Link>
            ) : (
                <span className="shrink-0 font-medium opacity-85 whitespace-nowrap">
                    Please ask your hospital owner to renew.
                </span>
            )}
        </div>
    )
}
