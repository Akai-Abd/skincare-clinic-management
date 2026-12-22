import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { getSpecialtyPack } from '@/lib/specialties/registry'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Plus } from 'lucide-react'

export const metadata: Metadata = { title: 'Encounters' }

export default async function EncountersPage() {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/onboarding')
    if (!ctx.permissions.has('encounters:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Clinical Encounters</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view clinical encounters.
                </p>
            </div>
        )
    }

    const supabase = await createClient()
    const { data: encounters } = await supabase
        .from('encounters')
        .select('id, encounter_date, specialty_key, visit_type, chief_complaint, status, patients(full_name, patient_code)')
        .eq('clinic_id', ctx.clinicId)
        .order('created_at', { ascending: false })
        .limit(50)

    return (
        <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Clinical Encounters</h1>
                    <p className="text-sm text-muted-foreground">
                        SOAP consultations, specialty charts, and signed visit notes.
                    </p>
                </div>
                {ctx.permissions.has('encounters:write') && (
                    <Button asChild className="w-full sm:w-auto">
                        <Link href="/encounters/new"><Plus className="w-4 h-4 mr-2" /> New Encounter</Link>
                    </Button>
                )}
            </div>
            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Recent Visits</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                    {(!encounters || encounters.length === 0) ? (
                        <p className="text-sm text-muted-foreground py-8 text-center">
                            No clinical encounters recorded yet. Start your first SOAP consultation above.
                        </p>
                    ) : (
                        encounters.map(enc => {
                            const pat = enc.patients as unknown as { full_name?: string; patient_code?: string } | null
                            const pack = getSpecialtyPack(enc.specialty_key)
                            return (
                                <Link
                                    key={enc.id}
                                    href={`/encounters/${enc.id}`}
                                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 rounded-lg border hover:border-teal-500/40 transition-colors"
                                >
                                    <div className="min-w-0">
                                        <p className="font-medium text-sm break-words">
                                            {pat?.full_name || 'Patient'} — {enc.chief_complaint || enc.visit_type}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {enc.encounter_date} • {pack.shortLabel}
                                        </p>
                                    </div>
                                    <Badge className="w-fit shrink-0" variant={enc.status === 'signed' || enc.status === 'amended' ? 'default' : 'secondary'}>
                                        {enc.status}
                                    </Badge>
                                </Link>
                            )
                        })
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
