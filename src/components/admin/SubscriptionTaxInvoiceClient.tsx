'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Printer } from 'lucide-react'
import type { AdminOrderInvoiceDTO } from '@/actions/platform-admin'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

interface SubscriptionTaxInvoiceClientProps {
    invoice: AdminOrderInvoiceDTO
    backHref?: string
    backLabel?: string
}

function formatInvoiceMoney(amount: number, currency = 'INR'): string {
    const safeCurrency = currency?.trim() || 'INR'
    const formatted = new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(amount)
    return safeCurrency === 'INR' ? `₹${formatted}` : `${safeCurrency} ${formatted}`
}

function formatDateTime(iso: string | null): string {
    if (!iso) return '—'
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
        timeZoneName: 'short',
    })
}

export function SubscriptionTaxInvoiceClient({
    invoice,
    backHref = '/admin/subscriptions',
    backLabel = 'Back to Subscriptions',
}: SubscriptionTaxInvoiceClientProps) {
    const [showMaskedUtr, setShowMaskedUtr] = useState(Boolean(invoice.utrMasked))
    const trimmedBillingName = invoice.billingName.trim()
    const trimmedClinicName = invoice.clinicName.trim()
    const shouldShowClinicNameSubline =
        trimmedBillingName.length > 0 &&
        trimmedBillingName.toLowerCase() !== trimmedClinicName.toLowerCase()

    return (
        <div className="min-h-dvh bg-background px-3 py-4 text-foreground sm:px-6 md:py-10 print:min-h-0 print:bg-white print:p-0 print:text-black">
            {/* Screen-only toolbar */}
            <div className="mx-auto mb-6 flex max-w-[21cm] flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
                <Button variant="outline" asChild className="w-full sm:w-auto">
                    <Link href={backHref}>
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        {backLabel}
                    </Link>
                </Button>

                <div className="flex flex-wrap items-center gap-4">
                    {invoice.utrMasked ? (
                        <div className="flex items-center gap-2">
                            <input
                                id="toggle-masked-utr"
                                type="checkbox"
                                checked={showMaskedUtr}
                                onChange={(event) => setShowMaskedUtr(event.target.checked)}
                                className="h-4 w-4 rounded border-border accent-teal-700"
                            />
                            <Label htmlFor="toggle-masked-utr" className="cursor-pointer text-sm">
                                Include masked UTR
                            </Label>
                        </div>
                    ) : null}

                    <Button
                        type="button"
                        onClick={() => typeof window !== 'undefined' && window.print()}
                        className="w-full sm:w-auto"
                    >
                        <Printer className="mr-2 h-4 w-4" />
                        Print Invoice
                    </Button>
                </div>
            </div>

            {/* Print-ready A4 Invoice Sheet */}
            <article className="mx-auto max-w-[21cm] rounded-xl border border-border bg-white p-4 text-neutral-900 shadow-sm sm:p-10 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
                <header className="flex flex-col gap-4 border-b-2 border-teal-700 pb-6 sm:flex-row sm:items-start sm:justify-between print:flex-row print:items-start print:justify-between">
                    <div className="space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">
                            {invoice.sellerName}
                        </p>
                        <h1 className="text-xl font-bold tracking-tight text-neutral-900 sm:text-3xl">
                            Tax Invoice / Payment Receipt
                        </h1>
                        <p className="text-xs text-neutral-600">
                            SaaS Subscription Billing · Direct UPI Verification
                        </p>
                    </div>

                    <div className="space-y-1.5 sm:text-right print:text-right">
                        <p className="font-mono text-sm font-semibold text-neutral-900">
                            {invoice.orderNumber}
                        </p>
                        <div>
                            <Badge
                                variant="outline"
                                className="border-emerald-300 bg-emerald-50 text-emerald-800 print:border-emerald-700 print:text-emerald-900"
                            >
                                <CheckCircle2 className="mr-1 h-3 w-3" />
                                Approved · Paid
                            </Badge>
                        </div>
                        <p className="text-xs text-neutral-600">
                            Issued: {formatDateTime(invoice.reviewedAt ?? invoice.createdAt)}
                        </p>
                    </div>
                </header>

                <section className="mt-6 grid gap-6 sm:grid-cols-2 print:grid-cols-2">
                    <div className="space-y-1">
                        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                            Billed To
                        </h2>
                        <p className="text-base font-semibold text-neutral-900">
                            {trimmedBillingName || invoice.clinicName}
                        </p>
                        {shouldShowClinicNameSubline ? (
                            <p className="text-sm text-neutral-700">{invoice.clinicName}</p>
                        ) : null}
                        {invoice.billingAddress ? (
                            <p className="whitespace-pre-line text-sm text-neutral-600">
                                {invoice.billingAddress}
                            </p>
                        ) : null}
                        {invoice.clinicTaxNumber ? (
                            <p className="text-xs font-medium text-neutral-700">
                                GSTIN / Tax ID:{' '}
                                <span className="font-mono">{invoice.clinicTaxNumber}</span>
                            </p>
                        ) : null}
                        {invoice.contactWhatsapp ? (
                            <p className="text-xs text-neutral-600">
                                Contact: {invoice.contactWhatsapp}
                            </p>
                        ) : null}
                    </div>

                    <div className="space-y-1.5 text-sm sm:text-right print:text-right">
                        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                            Payment &amp; Audit Details
                        </h2>
                        <p className="text-xs text-neutral-700">
                            <span className="text-neutral-500">Order Date: </span>
                            {formatDateTime(invoice.createdAt)}
                        </p>
                        {invoice.utrSubmittedAt ? (
                            <p className="text-xs text-neutral-700">
                                <span className="text-neutral-500">UTR Submitted: </span>
                                {formatDateTime(invoice.utrSubmittedAt)}
                            </p>
                        ) : null}
                        <p className="text-xs text-neutral-700">
                            <span className="text-neutral-500">Verified On: </span>
                            {formatDateTime(invoice.reviewedAt)}
                        </p>
                        {invoice.reviewedByEmail ? (
                            <p className="break-all text-xs text-neutral-700">
                                <span className="text-neutral-500">Approved By: </span>
                                {invoice.reviewedByEmail}
                            </p>
                        ) : null}
                        {showMaskedUtr && invoice.utrMasked ? (
                            <p className="text-xs text-neutral-800">
                                <span className="text-neutral-500">UPI / UTR Ref: </span>
                                <span className="font-mono font-semibold">{invoice.utrMasked}</span>
                            </p>
                        ) : null}
                    </div>
                </section>

                <section className="mt-8 overflow-x-auto print:overflow-visible rounded-md border border-neutral-200">
                    <table className="w-full border-collapse text-sm">
                        <thead>
                            <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-semibold uppercase tracking-wider text-neutral-600">
                                <th scope="col" className="px-4 py-3">Description</th>
                                <th scope="col" className="px-4 py-3 text-center">Qty</th>
                                <th scope="col" className="px-4 py-3 text-right">Base Rate</th>
                                <th scope="col" className="px-4 py-3 text-right">Discount</th>
                                <th scope="col" className="px-4 py-3 text-right">Taxable Value</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr className="border-b border-neutral-200">
                                <td className="px-4 py-4">
                                    <p className="font-semibold text-neutral-900">
                                        {invoice.planName} Subscription
                                    </p>
                                    <p className="text-xs text-neutral-600">
                                        {invoice.planDurationDays
                                            ? `${invoice.planDurationDays}-day software license access`
                                            : 'Software license access'}
                                        {invoice.couponCode
                                            ? ` · Coupon: ${invoice.couponCode}`
                                            : ''}
                                    </p>
                                </td>
                                <td className="px-4 py-4 text-center tabular-nums">1</td>
                                <td className="px-4 py-4 text-right tabular-nums whitespace-nowrap">
                                    {formatInvoiceMoney(invoice.baseAmount, invoice.currency)}
                                </td>
                                <td className="px-4 py-4 text-right tabular-nums whitespace-nowrap">
                                    {invoice.discountAmount > 0
                                        ? `-${formatInvoiceMoney(invoice.discountAmount, invoice.currency)}`
                                        : '—'}
                                </td>
                                <td className="px-4 py-4 text-right font-medium tabular-nums whitespace-nowrap">
                                    {formatInvoiceMoney(invoice.taxableAmount, invoice.currency)}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </section>

                <section className="mt-6 flex justify-end">
                    <dl className="w-full max-w-sm space-y-2 text-sm">
                        <div className="flex items-center justify-between text-neutral-700">
                            <dt>Base Amount</dt>
                            <dd className="tabular-nums">
                                {formatInvoiceMoney(invoice.baseAmount, invoice.currency)}
                            </dd>
                        </div>
                        {invoice.discountAmount > 0 ? (
                            <div className="flex items-center justify-between text-emerald-700">
                                <dt>
                                    Discount
                                    {invoice.couponCode ? ` (${invoice.couponCode})` : ''}
                                </dt>
                                <dd className="tabular-nums">
                                    -{formatInvoiceMoney(invoice.discountAmount, invoice.currency)}
                                </dd>
                            </div>
                        ) : null}
                        <div className="flex items-center justify-between border-t border-neutral-200 pt-2 text-neutral-800">
                            <dt className="font-medium">Taxable Amount</dt>
                            <dd className="font-medium tabular-nums">
                                {formatInvoiceMoney(invoice.taxableAmount, invoice.currency)}
                            </dd>
                        </div>
                        <div className="flex items-center justify-between text-neutral-700">
                            <dt>CGST ({invoice.cgstPercent}%)</dt>
                            <dd className="tabular-nums">
                                {formatInvoiceMoney(invoice.cgstAmount, invoice.currency)}
                            </dd>
                        </div>
                        <div className="flex items-center justify-between text-neutral-700">
                            <dt>SGST ({invoice.sgstPercent}%)</dt>
                            <dd className="tabular-nums">
                                {formatInvoiceMoney(invoice.sgstAmount, invoice.currency)}
                            </dd>
                        </div>
                        <div className="flex items-center justify-between text-neutral-600 text-xs">
                            <dt>Total GST ({invoice.gstPercent}%)</dt>
                            <dd className="tabular-nums">
                                {formatInvoiceMoney(invoice.gstAmount, invoice.currency)}
                            </dd>
                        </div>
                        <div className="flex items-center justify-between border-t-2 border-neutral-900 pt-3 text-base font-bold text-neutral-900">
                            <dt>Grand Total ({invoice.currency})</dt>
                            <dd className="tabular-nums">
                                {formatInvoiceMoney(invoice.totalAmount, invoice.currency)}
                            </dd>
                        </div>
                    </dl>
                </section>

                <footer className="mt-10 space-y-2 border-t border-neutral-200 pt-4 text-xs text-neutral-600">
                    <p>
                        Tax note: CGST + SGST breakdown is displayed for intra-state supply. For
                        inter-state supply, treat total tax ({invoice.gstPercent}%) as IGST.
                    </p>
                    <p>
                        This is a computer-generated GST invoice summary / payment receipt issued
                        following bank credit verification. No raw UTR or signing credentials are
                        embedded in this document.
                    </p>
                </footer>
            </article>
        </div>
    )
}
