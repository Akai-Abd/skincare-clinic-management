import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { formatCurrency } from "@/lib/utils"

export const metadata: Metadata = { title: "Billing" }
import { Button } from "@/components/ui/button"
import { Plus } from "lucide-react"
import Link from "next/link"
import { format } from "date-fns"
import { RevenueChart } from "@/components/billing/RevenueChart"
import { InvoicesTable } from "@/components/billing/InvoicesTable"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

import { InvoiceWithPatient } from "@/types"

export default async function InvoicesPage() {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('billing:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Invoices</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view billing or invoices.
                </p>
            </div>
        )
    }

    const { data: invoices } = await supabase
        .from('invoices')
        .select(`
            *,
            patient:patients!patient_id (full_name)
        `)
        .eq('clinic_id', ctx.clinicId)
        .order('created_at', { ascending: false })
        .limit(100)

    const typedInvoices = (invoices as unknown as InvoiceWithPatient[]) || []

    // Process data for chart (Client-side aggregation for simplicity, or SQL)
    // Group by date (DD MMM)
    const revenueMap = new Map<string, number>();

    // Initialize last 7 days with 0
    for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = format(d, "dd MMM");
        revenueMap.set(key, 0);
    }

    typedInvoices.forEach(inv => {
        const rawStatus = String(inv.status || '').toLowerCase()
        const rawPayStatus = String(inv.payment_status || '').toLowerCase()
        if (
            rawStatus === 'cancelled' ||
            rawStatus === 'void' ||
            rawStatus === 'refunded' ||
            rawStatus === 'draft' ||
            rawPayStatus === 'cancelled' ||
            rawPayStatus === 'void' ||
            rawPayStatus === 'refunded'
        ) {
            return
        }
        const rawState = rawPayStatus || rawStatus
        const total = Math.max(0, Number(inv.total || 0))
        const rawPaid = inv.amount_paid !== null && inv.amount_paid !== undefined ? Math.max(0, Number(inv.amount_paid || 0)) : 0
        const paid = rawPaid === 0 && (rawState === 'paid' || rawState === 'settled') ? total : Math.min(total, rawPaid)
        if (paid > 0) {
            const dateKey = format(new Date(inv.created_at), "dd MMM");
            if (revenueMap.has(dateKey)) {
                revenueMap.set(dateKey, (revenueMap.get(dateKey) || 0) + paid);
            }
        }
    });

    const chartData = Array.from(revenueMap.entries()).map(([date, total]) => ({ date, total }));

    return (
        <div className="flex-1 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Invoices</h2>
                <div className="flex items-center gap-2">
                    <Button asChild className="w-full sm:w-auto">
                        <Link href="/billing/new">
                            <Plus className="mr-2 h-4 w-4" /> Create Invoice
                        </Link>
                    </Button>
                </div>
            </div>

            <div className="grid gap-4 grid-cols-1 lg:grid-cols-7">
                <div className="min-w-0 lg:col-span-4">
                    <RevenueChart data={chartData} />
                </div>
                <Card className="min-w-0 lg:col-span-3">
                    <CardHeader>
                        <CardTitle>Total Revenue (Last 7 Days)</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">
                            {formatCurrency(
                                chartData.reduce((acc, curr) => acc + curr.total, 0),
                                ctx.clinic.currency,
                                ctx.clinic.locale
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle>Recent Invoices</CardTitle>
                </CardHeader>
                <CardContent>
                    <InvoicesTable invoices={typedInvoices} />
                </CardContent>
            </Card>
        </div>
    )
}
