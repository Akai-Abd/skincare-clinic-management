import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { TeamManagerClient } from '@/components/team/TeamManagerClient'

export const metadata: Metadata = { title: 'Team & Roles' }

export default async function TeamPage() {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/onboarding')
    if (!ctx.permissions.has('staff:manage')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Team & Roles</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Only hospital owners and administrators can manage team members.
                </p>
            </div>
        )
    }

    const supabase = await createClient()
    const [{ data: memberships }, { data: invites }] = await Promise.all([
        supabase
            .from('clinic_memberships')
            .select('id, user_id, role, is_provider, status, specialty_keys')
            .eq('clinic_id', ctx.clinicId)
            .order('created_at', { ascending: true }),
        supabase
            .from('clinic_invitations')
            .select('id, email, role, expires_at')
            .eq('clinic_id', ctx.clinicId)
            .is('accepted_at', null)
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false }),
    ])

    const userIds = (memberships ?? []).map(m => m.user_id)
    const { data: doctors } =
        userIds.length > 0
            ? await supabase.from('doctors').select('id, full_name, email').in('id', userIds)
            : { data: [] }

    const docMap = new Map((doctors ?? []).map(d => [d.id, d]))

    const enrichedMembers = (memberships ?? []).map(m => ({
        ...m,
        specialty_keys: m.specialty_keys ?? [],
        doctorName: docMap.get(m.user_id)?.full_name,
        doctorEmail: docMap.get(m.user_id)?.email,
    }))

    return (
        <div className="space-y-6 max-w-4xl">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Team & Access Control</h1>
                <p className="text-muted-foreground text-sm">
                    Manage doctors, nurses, receptionists, pharmacists, lab techs, and accountants for{' '}
                    <strong>{ctx.clinic.name}</strong>.
                </p>
            </div>
            <TeamManagerClient
                members={enrichedMembers}
                invitations={invites ?? []}
                currentUserRole={ctx.role}
                currentUserId={ctx.userId}
            />
        </div>
    )
}
