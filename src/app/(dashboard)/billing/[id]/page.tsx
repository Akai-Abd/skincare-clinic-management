import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { format, isValid, parseISO } from "date-fns"
import { ArrowLeft, Printer } from "lucide-react"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { formatCurrency } from "@/lib/utils"
import type { PaymentRecord } from "@/actions/revenue-ops"
import type { InvoiceItem } from "@/types"
import { PaymentsPanel } from "@/components/billing/PaymentsPanel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"

export const metadata: Metadata = { title: "Invoice Details" }

interface PageProps {
    params: Promise<{
        id: string
    }>
}

function formatInvoiceDate(value: string | null | undefined): string {
    if (!value) return "—"
    const parsed = parseISO(value)
    if (!isValid(parsed)) {
        const fallback = new Date(value)
        return isValid(fallback) ? format(fallback, "dd MMM yyyy") : "—"
    }
    return format(parsed, "dd MMM yyyy")
}

export default async function InvoiceDetailPage({ params }: PageProps) {
    const [supabase, ctx, { id }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        params,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('billing:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Invoice</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view invoices.
                </p>
            </div>
        )
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        notFound()
    }

    const [invoiceRes, paymentsRes] = await Promise.all([
        supabase
            .from('invoices')
            .select(
                `*,
                 patient:patients!patient_id (id, full_name, patient_code, phone),
                 items:invoice_items (*)`
            )
            .eq('id', id)
            .eq('clinic_id', ctx.clinicId)
            .single(),
        supabase
            .from('payments')
            .select('*')
            .eq('clinic_id', ctx.clinicId)
            .eq('invoice_id', id)
            .order('paid_at', { ascending: false })
            .limit(200),
    ])

    if (invoiceRes.error || !invoiceRes.data) {
        notFound()
    }

    if (paymentsRes.error) {
        console.error(
            JSON.stringify({
                level: 'error',
                event: 'invoice_payments_page_fetch_failed',
                code: paymentsRes.error.code ?? null,
            })
        )
    }

    const paymentsLoadError = paymentsRes.error
        ? 'Failed to load payment history. Refresh the page before recording a payment or refund.'
        : null
    const invoice = invoiceRes.data
    const patient = invoice.patient as {
        id: string
        full_name: string
        patient_code?: string | null
        phone?: string | null
    } | null
    const items = (invoice.items ?? []) as InvoiceItem[]
    const payments = paymentsRes.error ? [] : ((paymentsRes.data ?? []) as PaymentRecord[])
    const currency = invoice.currency || ctx.clinic.currency
    const locale = ctx.clinic.locale
    const canWriteBilling = ctx.permissions.has('billing:write')

    return (
        <div className="flex-1 space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3 min-w-0">
                    <Button variant="ghost" size="icon" asChild className="shrink-0">
                        <Link href="/billing" aria-label="Back to billing">
                            <ArrowLeft className="h-4 w-4" />
                        </Link>
                    </Button>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-2xl font-bold tracking-tight">
                                {invoice.invoice_number}
                            </h1>
                            <Badge
                                variant={
                                    invoice.status === 'paid'
                                        ? 'default'
                                        : invoice.status === 'pending' ||
                                            invoice.status === 'partial'
                                          ? 'secondary'
                                          : 'outline'
                                }
                            >
                                {invoice.payment_status || invoice.status}
                            </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground mt-0.5">
                            {patient ? (
                                <Link
                                    href={`/patients/${patient.id}`}
                                    className="hover:underline font-medium text-foreground"
                                >
                                    {patient.full_name}
                                </Link>
                            ) : (
                                'Unknown Patient'
                            )}{' '}
                            · {formatInvoiceDate(invoice.created_at)}
                        </p>
                    </div>
                </div>
                <Button variant="outline" asChild className="w-full sm:w-auto">
                    <Link href={`/billing/${invoice.id}/print`}>
                        <Printer className="mr-2 h-4 w-4" />
                        Print Invoice
                    </Link>
                </Button>
            </div>

            <PaymentsPanel
                invoiceId={invoice.id}
                invoiceStatus={String(invoice.status || '')}
                paymentStatus={invoice.payment_status ? String(invoice.payment_status) : null}
                total={Number(invoice.total ?? 0)}
                amountPaid={Number(invoice.amount_paid ?? 0)}
                currency={currency}
                locale={locale}
                initialPayments={payments}
                canWriteBilling={canWriteBilling}
                loadError={paymentsLoadError}
            />

            <Card>
                <CardHeader>
                    <CardTitle>Line Items</CardTitle>
                </CardHeader>
                <CardContent>
                    {items.length === 0 ? (
                        <div className="rounded-md border py-8 text-center text-sm text-muted-foreground">
                            No line items recorded.
                        </div>
                    ) : (
                        <>
                            <div className="space-y-2.5 md:hidden">
                                {items.map((item) => (
                                    <div key={item.id} className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                        <div className="break-words text-sm font-medium text-foreground">
                                            {item.description}
                                        </div>
                                        <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                                            <span className="text-muted-foreground">
                                                {item.quantity} × {formatCurrency(Number(item.unit_price) || 0, currency, locale)}
                                            </span>
                                            <span className="font-semibold text-foreground">
                                                {formatCurrency(Number(item.total) || 0, currency, locale)}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="hidden overflow-x-auto rounded-md border md:block">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Description</TableHead>
                                            <TableHead className="text-center">Qty</TableHead>
                                            <TableHead className="text-right">Unit Price</TableHead>
                                            <TableHead className="text-right">Total</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {items.map((item) => (
                                        <TableRow key={item.id}>
                                            <TableCell>{item.description}</TableCell>
                                            <TableCell className="text-center">
                                                {item.quantity}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-right">
                                                {formatCurrency(
                                                    Number(item.unit_price) || 0,
                                                    currency,
                                                    locale
                                                )}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-right font-medium">
                                                {formatCurrency(
                                                    Number(item.total) || 0,
                                                    currency,
                                                    locale
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
