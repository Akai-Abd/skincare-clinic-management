import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { formatCurrency, formatDateInTimeZone } from '@/lib/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export const metadata: Metadata = { title: 'Hospital Analytics' }

function getRollingWindowStart(days: number, timeZone: string): { iso: string; date: string } {
    const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    return {
        iso: start.toISOString(),
        date: formatDateInTimeZone(start, timeZone),
    }
}

export default async function AnalyticsPage() {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/onboarding')

    if (!ctx.permissions.has('analytics:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Analytics</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view hospital analytics.
                </p>
            </div>
        )
    }

    const supabase = await createClient()
    const { iso: windowStart, date: windowStartDate } = getRollingWindowStart(90, ctx.clinic.timezone)

    const [
        { count: patientCount },
        { count: encounterCount },
        { data: invoices },
        { data: appointments },
    ] = await Promise.all([
        supabase.from('patients').select('*', { count: 'exact', head: true }).eq('clinic_id', ctx.clinicId),
        supabase.from('encounters').select('*', { count: 'exact', head: true }).eq('clinic_id', ctx.clinicId),
        supabase
            .from('invoices')
            .select('total, amount_paid, status, payment_status')
            .eq('clinic_id', ctx.clinicId)
            .gte('created_at', windowStart)
            .limit(1000),
        supabase
            .from('appointments')
            .select('status')
            .eq('clinic_id', ctx.clinicId)
            .gte('appointment_date', windowStartDate)
            .limit(2000),
    ])

    const invRows = invoices ?? []
    let collected = 0
    let pending = 0
    for (const inv of invRows) {
        const total = Math.max(0, Number(inv.total || 0))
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
            continue
        }
        const rawState = rawPayStatus || rawStatus
        const rawPaid =
            inv.amount_paid !== null && inv.amount_paid !== undefined
                ? Math.max(0, Number(inv.amount_paid || 0))
                : 0
        const paid =
            rawPaid === 0 && (rawState === 'paid' || rawState === 'settled')
                ? total
                : rawPaid
        collected += Math.min(total, paid)
        pending += Math.max(0, total - paid)
    }

    const aptRows = appointments ?? []
    const noShows = aptRows.filter(a => a.status === 'no-show').length
    const noShowRate = aptRows.length > 0 ? ((noShows / aptRows.length) * 100).toFixed(1) : '0.0'

    const kpis = [
        { label: 'Total Patients', value: String(patientCount ?? 0), sub: 'Active in hospital' },
        { label: 'Clinical Encounters', value: String(encounterCount ?? 0), sub: 'All specialties' },
        { label: 'Collected Revenue (90d)', value: formatCurrency(collected, ctx.clinic.currency, ctx.clinic.locale), sub: 'Net paid amounts' },
        { label: 'Pending Receivables (90d)', value: formatCurrency(pending, ctx.clinic.currency, ctx.clinic.locale), sub: 'Outstanding balance' },
        { label: 'No-Show Rate (90d)', value: `${noShowRate}%`, sub: `${noShows} of ${aptRows.length} visits` },
    ]

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Hospital Analytics</h1>
                <p className="text-sm text-muted-foreground">
                    Role-gated operational & financial metrics for <strong>{ctx.clinic.name}</strong> ({ctx.clinic.currency}).
                </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {kpis.map(k => (
                    <Card key={k.label}>
                        <CardHeader className="pb-2">
                            <CardDescription>{k.label}</CardDescription>
                            <CardTitle className="text-2xl">{k.value}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <p className="text-xs text-muted-foreground">{k.sub}</p>
                        </CardContent>
                    </Card>
                ))}
            </div>
        </div>
    )
}
