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
import { PackagesPanel } from "@/components/billing/PackagesPanel"
import { InsuranceClaimsPanel } from "@/components/billing/InsuranceClaimsPanel"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type {
    InsuranceClaimRecord,
    PackageRecord,
    PatientPackageRecord,
} from "@/actions/revenue-ops"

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

    const canWriteBilling = ctx.permissions.has('billing:write')
    const canManageCatalog = ctx.permissions.has('catalog:manage')

    const [invoicesRes, packagesRes, patientPackagesRes, claimsRes] = await Promise.all([
        supabase
            .from('invoices')
            .select(`
                *,
                patient:patients!patient_id (full_name)
            `)
            .eq('clinic_id', ctx.clinicId)
            .order('created_at', { ascending: false })
            .limit(100),
        supabase
            .from('packages')
            .select('*')
            .eq('clinic_id', ctx.clinicId)
            .order('created_at', { ascending: false })
            .limit(200),
        supabase
            .from('patient_packages')
            .select(`
                *,
                patient:patients!patient_id (full_name),
                package:packages!package_id (name)
            `)
            .eq('clinic_id', ctx.clinicId)
            .order('purchased_at', { ascending: false })
            .limit(200),
        supabase
            .from('insurance_claims')
            .select(`
                *,
                patient:patients!patient_id (full_name),
                invoice:invoices!invoice_id (invoice_number, total)
            `)
            .eq('clinic_id', ctx.clinicId)
            .order('created_at', { ascending: false })
            .limit(200),
    ])

    const logQueryError = (event: string, code?: string | null) => {
        console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
    }

    if (invoicesRes.error) {
        logQueryError('billing_invoices_page_fetch_failed', invoicesRes.error.code)
    }
    if (packagesRes.error) {
        logQueryError('billing_packages_page_fetch_failed', packagesRes.error.code)
    }
    if (patientPackagesRes.error) {
        logQueryError('billing_patient_packages_page_fetch_failed', patientPackagesRes.error.code)
    }
    if (claimsRes.error) {
        logQueryError('billing_claims_page_fetch_failed', claimsRes.error.code)
    }

    const invoicesLoadError = invoicesRes.error
        ? 'Failed to load invoices. Please refresh the page.'
        : null
    const packagesCatalogLoadError = packagesRes.error
        ? 'Failed to load package catalog. Please refresh the page.'
        : null
    const patientPackagesLoadError = patientPackagesRes.error
        ? 'Failed to load assigned patient packages. Please refresh the page.'
        : null
    const claimsLoadError = claimsRes.error
        ? 'Failed to load insurance claims. Please refresh the page.'
        : null

    const typedInvoices = invoicesRes.error
        ? []
        : ((invoicesRes.data as unknown as InvoiceWithPatient[]) || [])
    const packages = packagesRes.error ? [] : ((packagesRes.data ?? []) as PackageRecord[])
    const patientPackages = patientPackagesRes.error
        ? []
        : ((patientPackagesRes.data ?? []) as unknown as PatientPackageRecord[])
    const claims = claimsRes.error
        ? []
        : ((claimsRes.data ?? []) as unknown as InsuranceClaimRecord[])
    const claimInvoiceOptions = typedInvoices.map((inv) => ({
        id: inv.id,
        invoice_number: inv.invoice_number,
        patient_id: inv.patient_id,
        total: Number(inv.total ?? 0),
    }))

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
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Billing</h2>
                {canWriteBilling && (
                    <div className="flex items-center gap-2">
                        <Button asChild className="w-full sm:w-auto">
                            <Link href="/billing/new">
                                <Plus className="mr-2 h-4 w-4" /> Create Invoice
                            </Link>
                        </Button>
                    </div>
                )}
            </div>

            <Tabs defaultValue="invoices" className="space-y-4">
                <TabsList className="w-full justify-start sm:justify-start overflow-x-auto">
                    <TabsTrigger value="invoices">Invoices</TabsTrigger>
                    <TabsTrigger value="packages">
                        Packages ({patientPackagesLoadError ? '—' : patientPackages.length})
                    </TabsTrigger>
                    <TabsTrigger value="claims">
                        Insurance Claims ({claimsLoadError ? '—' : claims.length})
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="invoices" className="space-y-4">
                    {invoicesLoadError && (
                        <div
                            role="alert"
                            className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                        >
                            {invoicesLoadError}
                        </div>
                    )}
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
                                    {invoicesLoadError
                                        ? '—'
                                        : formatCurrency(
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
                            {invoicesLoadError ? (
                                <p className="py-8 text-center text-sm text-destructive">
                                    Unable to display invoices. Please refresh the page.
                                </p>
                            ) : (
                                <InvoicesTable invoices={typedInvoices} />
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="packages">
                    <PackagesPanel
                        packages={packages}
                        patientPackages={patientPackages}
                        currency={ctx.clinic.currency}
                        locale={ctx.clinic.locale}
                        canWriteBilling={canWriteBilling}
                        canManageCatalog={canManageCatalog}
                        catalogLoadError={packagesCatalogLoadError}
                        assignmentsLoadError={patientPackagesLoadError}
                    />
                </TabsContent>

                <TabsContent value="claims">
                    <InsuranceClaimsPanel
                        claims={claims}
                        invoices={claimInvoiceOptions}
                        currency={ctx.clinic.currency}
                        locale={ctx.clinic.locale}
                        canWriteBilling={canWriteBilling}
                        loadError={claimsLoadError}
                    />
                </TabsContent>
            </Tabs>
        </div>
    )
}
