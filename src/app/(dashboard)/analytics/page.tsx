import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { formatCurrency } from '@/lib/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export const metadata: Metadata = { title: 'Clinic Analytics' }

export default async function AnalyticsPage() {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/login')

    if (!ctx.permissions.has('analytics:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Analytics</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view clinic analytics.
                </p>
            </div>
        )
    }

    const supabase = await createClient()
    const [
        { count: patientCount },
        { count: encounterCount },
        { data: invoices },
        { data: appointments },
    ] = await Promise.all([
        supabase.from('patients').select('*', { count: 'exact', head: true }).eq('clinic_id', ctx.clinicId),
        supabase.from('encounters').select('*', { count: 'exact', head: true }).eq('clinic_id', ctx.clinicId),
        supabase.from('invoices').select('total, status').eq('clinic_id', ctx.clinicId),
        supabase.from('appointments').select('status').eq('clinic_id', ctx.clinicId),
    ])

    const invRows = invoices ?? []
    const collected = invRows
        .filter(i => i.status === 'paid')
        .reduce((sum, i) => sum + Number(i.total || 0), 0)
    const pending = invRows
        .filter(i => i.status === 'pending')
        .reduce((sum, i) => sum + Number(i.total || 0), 0)

    const aptRows = appointments ?? []
    const noShows = aptRows.filter(a => a.status === 'no-show').length
    const noShowRate = aptRows.length > 0 ? ((noShows / aptRows.length) * 100).toFixed(1) : '0.0'

    const kpis = [
        { label: 'Total Patients', value: String(patientCount ?? 0), sub: 'Active in clinic' },
        { label: 'Clinical Encounters', value: String(encounterCount ?? 0), sub: 'All specialties' },
        { label: 'Collected Revenue', value: formatCurrency(collected, ctx.clinic.currency, ctx.clinic.locale), sub: 'Paid invoices' },
        { label: 'Pending Receivables', value: formatCurrency(pending, ctx.clinic.currency, ctx.clinic.locale), sub: 'Unpaid invoices' },
        { label: 'No-Show Rate', value: `${noShowRate}%`, sub: `${noShows} of ${aptRows.length} visits` },
    ]

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-3xl font-bold tracking-tight">Clinic Analytics</h1>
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
