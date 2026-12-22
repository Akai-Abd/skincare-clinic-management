import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { buildWhatsAppLink, getRecallReminderMessage } from '@/lib/whatsapp'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { MessageCircle } from 'lucide-react'

export const metadata: Metadata = { title: 'Follow-up Recalls' }

export default async function RecallsPage() {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/onboarding')
    if (!ctx.permissions.has('appointments:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Follow-up & Recall Queue</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view follow-up recalls.
                </p>
            </div>
        )
    }

    const supabase = await createClient()
    const { data: recalls } = await supabase
        .from('follow_up_recalls')
        .select('id, reason, due_date, status, patients(full_name, phone)')
        .eq('clinic_id', ctx.clinicId)
        .order('due_date', { ascending: true })
        .limit(100)

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Follow-up & Recall Queue</h1>
                <p className="text-sm text-muted-foreground">
                    Overdue visits, vaccine boosters, chronic disease reviews, and screening reminders.
                </p>
            </div>
            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Upcoming & Due Recalls</CardTitle>
                    <CardDescription>Send 1-click WhatsApp reminders formatted with your hospital country code (+{ctx.clinic.default_dial_code}).</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                    {(!recalls || recalls.length === 0) ? (
                        <p className="text-sm text-muted-foreground py-8 text-center">
                            No recalls scheduled yet. Set a follow-up date in any encounter to populate this list.
                        </p>
                    ) : (
                        recalls.map(r => {
                            const pat = r.patients as unknown as { full_name?: string; phone?: string } | null
                            const waUrl = pat?.phone
                                ? buildWhatsAppLink(
                                      pat.phone,
                                      getRecallReminderMessage({
                                          patientName: pat.full_name || 'Patient',
                                          clinicName: ctx.clinic.name,
                                          reason: r.reason,
                                          dueDate: r.due_date,
                                      }),
                                      ctx.clinic.default_dial_code
                                  )
                                : ''
                            return (
                                <div key={r.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 rounded-lg border">
                                    <div className="min-w-0">
                                        <p className="font-medium text-sm break-words">{pat?.full_name || 'Patient'} — {r.reason}</p>
                                        <p className="text-xs text-muted-foreground">Due: {r.due_date}</p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                        <Badge variant="outline">{r.status}</Badge>
                                        {waUrl && (
                                            <Button size="sm" variant="outline" asChild>
                                                <a href={waUrl} target="_blank" rel="noopener noreferrer">
                                                    <MessageCircle className="w-3.5 h-3.5 mr-1 text-emerald-500" /> Remind
                                                </a>
                                            </Button>
                                        )}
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
