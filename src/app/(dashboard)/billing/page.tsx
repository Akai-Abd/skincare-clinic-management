import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"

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
        if (inv.status === 'paid' || inv.payment_status === 'paid') {
            const dateKey = format(new Date(inv.created_at), "dd MMM");
            if (revenueMap.has(dateKey)) {
                revenueMap.set(dateKey, (revenueMap.get(dateKey) || 0) + (inv.total || 0));
            }
        }
    });

    const chartData = Array.from(revenueMap.entries()).map(([date, total]) => ({ date, total }));

    return (
        <div className="flex-1 space-y-4 p-8 pt-6">
            <div className="flex items-center justify-between space-y-2">
                <h2 className="text-3xl font-bold tracking-tight">Invoices</h2>
                <div className="flex items-center space-x-2">
                    <Button asChild>
                        <Link href="/billing/new">
                            <Plus className="mr-2 h-4 w-4" /> Create Invoice
                        </Link>
                    </Button>
                </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
                <div className="col-span-4">
                    <RevenueChart data={chartData} />
                </div>
                <Card className="col-span-3">
                    <CardHeader>
                        <CardTitle>Total Revenue (Last 7 Days)</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">
                            ₹{chartData.reduce((acc, curr) => acc + curr.total, 0).toFixed(2)}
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
