import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export const metadata: Metadata = { title: 'Labs & Diagnostic Orders' }

export default async function OrdersPage() {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/onboarding')
    if (!ctx.permissions.has('orders:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Labs & Diagnostic Orders</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view diagnostic orders.
                </p>
            </div>
        )
    }

    const supabase = await createClient()
    const { data: orders } = await supabase
        .from('diagnostic_orders')
        .select('id, order_type, panel_name, priority, status, ordered_at, patients(full_name, patient_code)')
        .eq('clinic_id', ctx.clinicId)
        .order('ordered_at', { ascending: false })
        .limit(100)

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Labs & Diagnostic Orders</h1>
                <p className="text-sm text-muted-foreground">
                    Track lab panels, imaging, pathology, and cardiology investigations across patients.
                </p>
            </div>
            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Active & Recent Orders</CardTitle>
                    <CardDescription>Create orders from any patient encounter workspace.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                    {(!orders || orders.length === 0) ? (
                        <p className="text-sm text-muted-foreground py-8 text-center">
                            No diagnostic orders found.
                        </p>
                    ) : (
                        orders.map(ord => {
                            const pat = ord.patients as unknown as { full_name?: string; patient_code?: string } | null
                            return (
                                <div key={ord.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 rounded-lg border">
                                    <div className="min-w-0">
                                        <p className="font-medium text-sm break-words">{ord.panel_name}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {pat?.full_name || 'Patient'} • {ord.order_type} •{' '}
                                            {new Date(ord.ordered_at).toLocaleDateString(ctx.clinic.locale, {
                                                timeZone: ctx.clinic.timezone,
                                            })}
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap gap-2 shrink-0">
                                        <Badge variant={ord.priority === 'stat' ? 'destructive' : 'outline'}>
                                            {ord.priority}
                                        </Badge>
                                        <Badge variant="secondary">{ord.status}</Badge>
                                    </div>
                                </div>
                            )
                        })
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
