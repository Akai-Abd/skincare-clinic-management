import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { formatDateInTimeZone } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Calendar, Plus, Stethoscope } from 'lucide-react'

export const metadata: Metadata = { title: 'Live Queue' }

export default async function QueuePage() {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/onboarding')
    if (!ctx.permissions.has('queue:manage')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Live OP Queue</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view or manage the hospital queue.
                </p>
            </div>
        )
    }

    const supabase = await createClient()
    const today = formatDateInTimeZone(new Date(), ctx.clinic.timezone)

    const { data: rows } = await supabase
        .from('appointments')
        .select('id, token_number, appointment_time, type, status, room_label, is_telehealth, patient_id, patients(full_name, patient_code, phone)')
        .eq('clinic_id', ctx.clinicId)
        .eq('appointment_date', today)
        .order('appointment_time', { ascending: true })

    const queue = rows ?? []
    const columns = [
        { key: 'scheduled', title: 'Scheduled', items: queue.filter(r => r.status === 'scheduled') },
        { key: 'waiting', title: 'Checked In / Waiting', items: queue.filter(r => r.status === 'checked_in' || r.status === 'in_waiting') },
        { key: 'active', title: 'In Consultation', items: queue.filter(r => r.status === 'in_consultation') },
        { key: 'done', title: 'Completed', items: queue.filter(r => r.status === 'completed') },
    ]

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Live OP Queue</h1>
                    <p className="text-xs sm:text-sm text-muted-foreground break-words">
                        {today} • {ctx.clinic.name} ({ctx.clinic.timezone})
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button variant="outline" asChild className="flex-1 sm:flex-none">
                        <Link href="/appointments"><Calendar className="w-4 h-4 mr-2" /> Calendar</Link>
                    </Button>
                    {ctx.permissions.has('encounters:write') && (
                        <Button asChild className="flex-1 sm:flex-none">
                            <Link href="/encounters/new"><Plus className="w-4 h-4 mr-2" /> Start Encounter</Link>
                        </Button>
                    )}
                </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                {columns.map(col => (
                    <Card key={col.key}>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm flex items-center justify-between">
                                <span>{col.title}</span>
                                <Badge variant="secondary">{col.items.length}</Badge>
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2.5">
                            {col.items.length === 0 ? (
                                <p className="text-xs text-muted-foreground py-4 text-center">No patients</p>
                            ) : (
                                col.items.map(item => {
                                    const pat = item.patients as unknown as { full_name?: string; patient_code?: string } | null
                                    return (
                                        <div key={item.id} className="p-3 rounded-lg border space-y-2 bg-card">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="font-medium text-sm truncate">
                                                        {item.token_number ? `#${item.token_number} ` : ''}
                                                        {pat?.full_name || 'Patient'}
                                                    </p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {String(item.appointment_time).slice(0, 5)} • {item.type || 'Consultation'}
                                                    </p>
                                                </div>
                                                {item.is_telehealth && <Badge variant="outline" className="text-[10px]">Video</Badge>}
                                            </div>
                                            {ctx.permissions.has('encounters:write') && (
                                                <div className="flex gap-2">
                                                    <Button size="sm" variant="outline" className="w-full h-7 text-xs" asChild>
                                                        <Link href={`/encounters/new?patientId=${item.patient_id}&appointmentId=${item.id}`}>
                                                            <Stethoscope className="w-3 h-3 mr-1" /> Consult
                                                        </Link>
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    )
                                })
                            )}
                        </CardContent>
                    </Card>
                ))}
            </div>
        </div>
    )
}
