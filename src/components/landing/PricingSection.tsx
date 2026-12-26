'use client'

import { useMemo, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle2, MessageCircle, Sparkles, Tag, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
    calculateOrderPricing,
    type CouponRule,
} from '@/lib/licensing/subscription-policy'
import { buildWhatsAppLink } from '@/lib/whatsapp'
import { cn } from '@/lib/utils'

export type BillingInterval = 'monthly' | 'half_yearly' | 'yearly'

export interface PricingPlanDTO {
    id: string
    slug: string
    name: string
    description: string
    billingInterval: BillingInterval
    durationDays: number
    basePrice: number
    currency: string
    gstPercent: number
    features: string[]
    maxProviders: number
    maxStaff: number
    maxLocations: number
    maxSpecialties: number
    maxTransfers: number
    isHighlighted: boolean
    sortOrder: number
}

export type CouponValidationResponse =
    | { ok: true; coupon: CouponRule; code: string }
    | { ok: false; error: string }

export interface PricingSectionProps {
    plans: PricingPlanDTO[]
    supportWhatsApp?: string
    onValidateCoupon?: (code: string, planSlug?: string) => Promise<CouponValidationResponse>
}

type FilterValue = 'all' | BillingInterval

const FILTER_TABS: ReadonlyArray<{ value: FilterValue; label: string }> = [
    { value: 'all', label: 'All' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'half_yearly', label: '6-Month' },
    { value: 'yearly', label: 'Yearly' },
]

const INTERVAL_LABELS: Record<BillingInterval, string> = {
    monthly: 'Monthly',
    half_yearly: '6-Month',
    yearly: 'Yearly',
}

function formatAmount(amount: number, currency: string): string {
    const safeCurrency = currency?.trim() || 'INR'
    const formatted = new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(amount)
    return safeCurrency === 'INR' ? `₹${formatted}` : `${safeCurrency} ${formatted}`
}

export function PricingSection({
    plans,
    supportWhatsApp,
    onValidateCoupon,
}: PricingSectionProps) {
    const [activeFilter, setActiveFilter] = useState<FilterValue>('all')
    const [couponInput, setCouponInput] = useState('')
    const [appliedCoupon, setAppliedCoupon] = useState<CouponRule | null>(null)
    const [appliedCode, setAppliedCode] = useState<string | null>(null)
    const [couponMessage, setCouponMessage] = useState<{
        tone: 'info' | 'success' | 'error'
        text: string
    } | null>(null)
    const [isValidatingCoupon, setIsValidatingCoupon] = useState(false)
    const [selectedPlan, setSelectedPlan] = useState<PricingPlanDTO | null>(null)

    const filteredPlans = useMemo(() => {
        if (activeFilter === 'all') return plans
        return plans.filter(plan => plan.billingInterval === activeFilter)
    }, [plans, activeFilter])

    const selectedPricing = useMemo(() => {
        if (!selectedPlan) return null
        return calculateOrderPricing(
            selectedPlan.basePrice,
            selectedPlan.gstPercent,
            appliedCoupon,
        )
    }, [selectedPlan, appliedCoupon])

    const supportLink = useMemo(() => {
        if (!supportWhatsApp?.trim()) return ''
        const message = selectedPlan
            ? `Hi, I'd like help subscribing to the ${selectedPlan.name} (${selectedPlan.durationDays} days) plan on Doctor's Pro.`
            : "Hi, I'd like help choosing a subscription plan on Doctor's Pro."
        return buildWhatsAppLink(supportWhatsApp, message)
    }, [supportWhatsApp, selectedPlan])

    async function handleApplyCoupon(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const normalized = couponInput.trim().toUpperCase()
        if (!normalized) {
            setCouponMessage({ tone: 'error', text: 'Enter a coupon code to check.' })
            return
        }

        if (!onValidateCoupon) {
            setAppliedCoupon(null)
            setAppliedCode(null)
            setCouponMessage({
                tone: 'info',
                text: 'Coupon verification is applied at checkout after sign-in.',
            })
            return
        }

        setIsValidatingCoupon(true)
        setCouponMessage(null)
        try {
            const targetPlanSlug = filteredPlans[0]?.slug ?? plans[0]?.slug
            const result = await onValidateCoupon(normalized, targetPlanSlug)
            if (result.ok) {
                setAppliedCoupon(result.coupon)
                setAppliedCode(result.code)
                setCouponMessage({
                    tone: 'success',
                    text: `Coupon ${result.code} applied to eligible plans.`,
                })
            } else {
                setAppliedCoupon(null)
                setAppliedCode(null)
                setCouponMessage({ tone: 'error', text: result.error })
            }
        } catch {
            setAppliedCoupon(null)
            setAppliedCode(null)
            setCouponMessage({
                tone: 'error',
                text: 'Unable to validate coupon right now. Please try again at checkout.',
            })
        } finally {
            setIsValidatingCoupon(false)
        }
    }

    function handleClearCoupon() {
        setCouponInput('')
        setAppliedCoupon(null)
        setAppliedCode(null)
        setCouponMessage(null)
    }

    return (
        <section
            id="pricing"
            className="scroll-mt-20 border-t border-slate-200/80 bg-slate-100/60 py-14 sm:py-20 lg:py-24 dark:border-white/10 dark:bg-white/[0.015]"
        >
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-3xl text-center">
                    <Badge
                        variant="outline"
                        className="mb-4 border-teal-500/30 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300"
                    >
                        <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Transparent Hospital Subscriptions
                    </Badge>
                    <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                        Simple plans built to scale with your practice
                    </h2>
                    <p className="mt-3 sm:mt-4 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-400">
                        Direct UPI payment with clear GST breakdowns, renewal stacking, and a
                        read-only grace window so clinical records are never locked out.
                    </p>
                </div>

                {/* Controls: Billing interval filter + Coupon bar */}
                <div className="mt-8 sm:mt-10 flex flex-col items-stretch sm:items-center justify-between gap-4 lg:flex-row">
                    <div
                        role="group"
                        aria-label="Filter plans by billing interval"
                        className="grid w-full grid-cols-4 gap-1 rounded-full border border-slate-200 bg-white/90 p-1 shadow-sm sm:inline-flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-center dark:border-white/10 dark:bg-[#0a101d]"
                    >
                        {FILTER_TABS.map(tab => {
                            const isActive = activeFilter === tab.value
                            return (
                                <button
                                    key={tab.value}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() => setActiveFilter(tab.value)}
                                    className={cn(
                                        'min-h-10 whitespace-nowrap rounded-full px-1.5 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 sm:px-4 sm:text-sm',
                                        isActive
                                            ? 'bg-gradient-to-r from-teal-700 to-blue-700 text-white shadow-sm dark:from-teal-400 dark:to-blue-500 dark:text-slate-950'
                                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white',
                                    )}
                                >
                                    {tab.label}
                                </button>
                            )
                        })}
                    </div>

                    <form
                        onSubmit={handleApplyCoupon}
                        className="flex w-full flex-col gap-1.5 sm:max-w-md"
                    >
                        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                            <label htmlFor="pricing-coupon-input" className="sr-only">
                                Have a coupon code?
                            </label>
                            <div className="relative flex-1">
                                <Tag
                                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                                    aria-hidden="true"
                                />
                                <Input
                                    id="pricing-coupon-input"
                                    value={couponInput}
                                    onChange={event => setCouponInput(event.target.value)}
                                    placeholder="Have a coupon code?"
                                    autoComplete="off"
                                    className="h-11 border-slate-300 bg-white pl-9 pr-10 text-base uppercase placeholder:normal-case sm:h-10 sm:text-sm dark:border-white/15 dark:bg-[#0a101d]"
                                />
                                {(couponInput || appliedCode) && (
                                    <button
                                        type="button"
                                        onClick={handleClearCoupon}
                                        aria-label="Clear coupon code"
                                        className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white"
                                    >
                                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                )}
                            </div>
                            <Button
                                type="submit"
                                variant="outline"
                                disabled={isValidatingCoupon}
                                className="h-11 w-full shrink-0 border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-50 sm:h-10 sm:w-auto dark:border-white/15 dark:bg-[#0a101d] dark:text-white dark:hover:bg-white/10"
                            >
                                {isValidatingCoupon ? 'Checking...' : 'Apply Coupon'}
                            </Button>
                        </div>

                        {couponMessage ? (
                            <p
                                role="status"
                                className={cn(
                                    'text-xs font-medium',
                                    couponMessage.tone === 'success' &&
                                        'text-teal-700 dark:text-teal-300',
                                    couponMessage.tone === 'error' &&
                                        'text-rose-600 dark:text-rose-400',
                                    couponMessage.tone === 'info' &&
                                        'text-slate-600 dark:text-slate-400',
                                )}
                            >
                                {couponMessage.text}
                            </p>
                        ) : !onValidateCoupon ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Coupon verification is applied at checkout after sign-in.
                            </p>
                        ) : null}
                    </form>
                </div>

                {/* Plans Grid or Clean Empty State */}
                {plans.length === 0 ? (
                    <div className="mt-8 sm:mt-12 rounded-2xl sm:rounded-3xl border border-slate-200/85 bg-white/95 p-6 text-center shadow-sm sm:p-12 dark:border-white/10 dark:bg-[#0a101d]/80">
                        <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                            Subscription plans are temporarily unavailable
                        </h3>
                        <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600 dark:text-slate-400">
                            We could not load live plan catalog data right now. You can still start
                            your workspace setup or reach support for current pricing details.
                        </p>
                        <div className="mt-6 flex flex-col items-stretch justify-center gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                            <Button
                                asChild
                                className="h-11 w-full border-0 bg-gradient-to-r from-teal-700 to-blue-700 font-semibold text-white hover:from-teal-800 hover:to-blue-800 sm:h-10 sm:w-auto dark:from-teal-400 dark:to-blue-500 dark:text-slate-950"
                            >
                                <Link href="/signup">
                                    Start Free Setup
                                    <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                                </Link>
                            </Button>
                            <Button asChild variant="outline" className="h-11 w-full sm:h-10 sm:w-auto">
                                <Link href="/support">Contact Support</Link>
                            </Button>
                            {supportLink && (
                                <Button asChild variant="outline" className="h-11 w-full sm:h-10 sm:w-auto">
                                    <a href={supportLink} target="_blank" rel="noopener noreferrer">
                                        <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />
                                        WhatsApp Support
                                    </a>
                                </Button>
                            )}
                        </div>
                    </div>
                ) : filteredPlans.length === 0 ? (
                    <div className="mt-8 sm:mt-12 rounded-2xl sm:rounded-3xl border border-slate-200/85 bg-white/95 p-6 text-center shadow-sm sm:p-8 dark:border-white/10 dark:bg-[#0a101d]/80">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                            No active plans match the selected billing interval.
                        </p>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setActiveFilter('all')}
                            className="mt-4 h-10 w-full sm:h-9 sm:w-auto"
                        >
                            Show All Plans
                        </Button>
                    </div>
                ) : (
                    <div className="mt-8 sm:mt-12 grid gap-4 sm:gap-6 md:grid-cols-2 lg:grid-cols-3 lg:items-stretch">
                        {filteredPlans.map(plan => {
                            const pricing = calculateOrderPricing(
                                plan.basePrice,
                                plan.gstPercent,
                                appliedCoupon,
                            )
                            const hasDiscount = pricing.discountAmount > 0

                            return (
                                <article
                                    key={plan.id}
                                    className={cn(
                                        'min-w-0 relative flex flex-col rounded-2xl sm:rounded-3xl border p-5 transition-all sm:p-7',
                                        plan.isHighlighted
                                            ? 'border-teal-600/60 bg-white shadow-xl shadow-teal-700/10 ring-2 ring-teal-600/20 dark:border-teal-400/60 dark:bg-[#0d1726] dark:shadow-teal-500/10 dark:ring-teal-400/25'
                                            : 'border-slate-200/85 bg-white/95 shadow-sm hover:border-teal-500/35 hover:shadow-md dark:border-white/10 dark:bg-[#0a101d]/80 dark:hover:border-teal-400/35',
                                    )}
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
                                        <div className="min-w-0">
                                            <p className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                                                {INTERVAL_LABELS[plan.billingInterval]} ·{' '}
                                                {plan.durationDays} days
                                            </p>
                                            <h3 className="mt-1.5 text-xl font-bold text-slate-900 dark:text-white">
                                                {plan.name}
                                            </h3>
                                        </div>
                                        {plan.isHighlighted && (
                                            <Badge className="shrink-0 border-0 bg-gradient-to-r from-teal-700 to-blue-700 text-white dark:from-teal-400 dark:to-blue-500 dark:text-slate-950">
                                                Most Popular
                                            </Badge>
                                        )}
                                    </div>

                                    {plan.description && (
                                        <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                                            {plan.description}
                                        </p>
                                    )}

                                    <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                            <span
                                                className={cn(
                                                    'text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white',
                                                    hasDiscount && 'text-2xl text-slate-400 line-through dark:text-slate-500',
                                                )}
                                            >
                                                {formatAmount(pricing.baseAmount, plan.currency)}
                                            </span>
                                            {hasDiscount && (
                                                <span className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                                                    {formatAmount(pricing.taxableAmount, plan.currency)}
                                                </span>
                                            )}
                                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                                + {plan.gstPercent}% GST
                                            </span>
                                        </div>

                                        <div className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                                            {hasDiscount && (
                                                <p className="font-semibold text-teal-700 dark:text-teal-300">
                                                    Coupon {appliedCode}: -
                                                    {formatAmount(pricing.discountAmount, plan.currency)}
                                                </p>
                                            )}
                                            <p>
                                                GST ({plan.gstPercent}%):{' '}
                                                {formatAmount(pricing.gstAmount, plan.currency)}
                                            </p>
                                            <p className="font-semibold text-slate-900 dark:text-slate-200">
                                                Total payable:{' '}
                                                {formatAmount(pricing.totalAmount, plan.currency)}
                                            </p>
                                        </div>
                                    </div>

                                    <dl className="mt-5 grid grid-cols-2 gap-x-3 gap-y-2 border-b border-slate-100 pb-4 text-xs dark:border-white/10">
                                        <div>
                                            <dt className="text-slate-500 dark:text-slate-400">
                                                Providers
                                            </dt>
                                            <dd className="font-semibold text-slate-900 dark:text-slate-100">
                                                Up to {plan.maxProviders}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-slate-500 dark:text-slate-400">
                                                Staff
                                            </dt>
                                            <dd className="font-semibold text-slate-900 dark:text-slate-100">
                                                Up to {plan.maxStaff}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-slate-500 dark:text-slate-400">
                                                Locations
                                            </dt>
                                            <dd className="font-semibold text-slate-900 dark:text-slate-100">
                                                {plan.maxLocations}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-slate-500 dark:text-slate-400">
                                                Specialties
                                            </dt>
                                            <dd className="font-semibold text-slate-900 dark:text-slate-100">
                                                Up to {plan.maxSpecialties}
                                            </dd>
                                        </div>
                                    </dl>

                                    <ul className="mt-5 flex-1 space-y-2.5">
                                        {plan.features.map(feature => (
                                            <li
                                                key={feature}
                                                className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300"
                                            >
                                                <CheckCircle2
                                                    className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-300"
                                                    aria-hidden="true"
                                                />
                                                <span>{feature}</span>
                                            </li>
                                        ))}
                                    </ul>

                                    <Button
                                        type="button"
                                        size="lg"
                                        onClick={() => setSelectedPlan(plan)}
                                        className={cn(
                                            'mt-6 sm:mt-7 h-11 w-full font-semibold',
                                            plan.isHighlighted
                                                ? 'border-0 bg-gradient-to-r from-teal-700 to-blue-700 text-white shadow-md shadow-teal-700/20 hover:from-teal-800 hover:to-blue-800 dark:from-teal-400 dark:to-blue-500 dark:text-slate-950 dark:hover:from-teal-300 dark:hover:to-blue-400'
                                                : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 dark:border-white/15 dark:bg-white/5 dark:text-white dark:hover:bg-white/10',
                                        )}
                                    >
                                        Subscribe Now
                                        <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                                    </Button>
                                </article>
                            )
                        })}
                    </div>
                )}

                <p className="mt-8 text-center text-xs text-slate-600 dark:text-slate-400">
                    Questions about GST, UPI/UTR verification, or license transfers?{' '}
                    <Link
                        href="/faq"
                        className="font-semibold text-teal-700 underline-offset-4 hover:underline dark:text-teal-300"
                    >
                        Read our FAQ
                    </Link>
                    .
                </p>
            </div>

            <Dialog
                open={selectedPlan !== null}
                onOpenChange={open => {
                    if (!open) setSelectedPlan(null)
                }}
            >
                <DialogContent className="border-slate-200 bg-white text-slate-900 sm:max-w-md dark:border-white/15 dark:bg-[#0a101d] dark:text-slate-100">
                    {selectedPlan && selectedPricing && (
                        <>
                            <DialogHeader className="pr-8">
                                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-white">
                                    {selectedPlan.name}
                                </DialogTitle>
                                <DialogDescription className="text-slate-600 dark:text-slate-400">
                                    {INTERVAL_LABELS[selectedPlan.billingInterval]} plan ·{' '}
                                    {selectedPlan.durationDays} days · up to{' '}
                                    {selectedPlan.maxProviders} providers &amp;{' '}
                                    {selectedPlan.maxStaff} staff
                                </DialogDescription>
                            </DialogHeader>

                            <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-white/10 dark:bg-white/[0.03]">
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-slate-600 dark:text-slate-400">
                                        Base price
                                    </span>
                                    <span className="shrink-0 font-medium tabular-nums">
                                        {formatAmount(
                                            selectedPricing.baseAmount,
                                            selectedPlan.currency,
                                        )}
                                    </span>
                                </div>
                                {selectedPricing.discountAmount > 0 && (
                                    <div className="flex items-center justify-between gap-3 text-teal-700 dark:text-teal-300">
                                        <span className="min-w-0 break-words">Discount ({appliedCode})</span>
                                        <span className="shrink-0 font-medium tabular-nums">
                                            -
                                            {formatAmount(
                                                selectedPricing.discountAmount,
                                                selectedPlan.currency,
                                            )}
                                        </span>
                                    </div>
                                )}
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-slate-600 dark:text-slate-400">
                                        Taxable subtotal
                                    </span>
                                    <span className="shrink-0 font-medium tabular-nums">
                                        {formatAmount(
                                            selectedPricing.taxableAmount,
                                            selectedPlan.currency,
                                        )}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-slate-600 dark:text-slate-400">
                                        GST ({selectedPlan.gstPercent}%)
                                    </span>
                                    <span className="shrink-0 font-medium tabular-nums">
                                        {formatAmount(
                                            selectedPricing.gstAmount,
                                            selectedPlan.currency,
                                        )}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-2 text-base font-bold dark:border-white/10">
                                    <span>Total payable</span>
                                    <span className="shrink-0 tabular-nums">
                                        {formatAmount(
                                            selectedPricing.totalAmount,
                                            selectedPlan.currency,
                                        )}
                                    </span>
                                </div>
                            </div>

                            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                Create an account or sign in to generate your subscription order,
                                complete direct UPI payment, and submit your UTR number for
                                verification. Final pricing and any coupon code are validated
                                server-side at checkout.
                            </p>

                            <DialogFooter className="flex-col gap-2 sm:flex-col">
                                <Button
                                    asChild
                                    className="h-auto min-h-11 w-full whitespace-normal border-0 bg-gradient-to-r from-teal-700 to-blue-700 py-2.5 text-center font-semibold text-white hover:from-teal-800 hover:to-blue-800 dark:from-teal-400 dark:to-blue-500 dark:text-slate-950"
                                >
                                    <Link
                                        href={`/signup?plan=${encodeURIComponent(selectedPlan.slug)}${appliedCode ? `&coupon=${encodeURIComponent(appliedCode)}` : ''}`}
                                    >
                                        Create Account &amp; Subscribe
                                        <ArrowRight className="ml-1.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                    </Link>
                                </Button>
                                <Button
                                    asChild
                                    variant="outline"
                                    className="h-auto min-h-11 w-full whitespace-normal border-slate-300 py-2.5 text-center dark:border-white/15"
                                >
                                    <Link href="/login?next=/settings/subscription">
                                        Already have an account? Sign In
                                    </Link>
                                </Button>
                                {supportLink && (
                                    <Button
                                        asChild
                                        variant="ghost"
                                        className="h-auto min-h-11 w-full whitespace-normal py-2.5 text-center text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-white/5"
                                    >
                                        <a
                                            href={supportLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            <MessageCircle
                                                className="mr-1.5 h-4 w-4 shrink-0"
                                                aria-hidden="true"
                                            />
                                            Questions? Chat on WhatsApp
                                        </a>
                                    </Button>
                                )}
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </section>
    )
}
