import { Sidebar } from '@/components/app/Sidebar'
import { Header } from '@/components/app/Header'
import { SubscriptionBanner } from '@/components/app/SubscriptionBanner'
import { createClient, getAuthUser } from '@/lib/supabase/server'
import {
    getActiveClinicContext,
    type ClinicMembershipOption,
} from '@/lib/auth/clinic-context'
import {
    evaluateSubscriptionAccess,
    type SubscriptionAccess,
    type SubscriptionStatus,
} from '@/lib/licensing/subscription-policy'
import { getServiceRoleClient } from '@/lib/licensing/write-guard'
import { logActionErrorCode } from '@/lib/observability/action-log'
import { getMergedSpecialtyConfig } from '@/lib/specialties/registry'
import { isPlatformAdminEmail } from '@/lib/auth/platform-admin'
import { redirect } from 'next/navigation'
import { APP_BRAND } from '@/lib/brand'

export interface ShellDoctorProfile {
    full_name: string
    specialization: string
    clinic_name: string
    clinic_id: string
    clinic_logo_url?: string | null
    profile_photo_url?: string | null
    role: string
    timezone: string
    locale: string
    currency: string
    enabled_modules: string[]
    permissions: string[]
    memberships: ClinicMembershipOption[]
    is_platform_admin?: boolean
}

export default async function DashboardLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const authUser = await getAuthUser()

    if (!authUser) {
        return redirect('/login')
    }

    const ctx = await getActiveClinicContext()

    // Authenticated user with zero clinics/profile goes straight to onboarding wizard
    if (!ctx) {
        return redirect('/onboarding')
    }

    const merged = getMergedSpecialtyConfig(ctx.specialtyKeys)
    const canManageClinic = ctx.permissions.has('clinic:manage')
    const isPlatformAdmin = Boolean(
        authUser.email &&
            authUser.email_confirmed_at &&
            isPlatformAdminEmail(authUser.email, process.env.PLATFORM_ADMIN_EMAILS),
    )

    let subscriptionAccess: SubscriptionAccess | null = null
    try {
        const serviceClient = getServiceRoleClient()
        if (!serviceClient) {
            logActionErrorCode('subscription_banner_missing_service_role', 'MISSING_SERVICE_ROLE_KEY')
        }
        const subClient = serviceClient ?? (await createClient())
        const { data: subRow, error: subError } = await subClient
            .from('clinic_subscriptions')
            .select('status, expires_at')
            .eq('clinic_id', ctx.clinicId)
            .maybeSingle()

        if (!subError) {
            subscriptionAccess = evaluateSubscriptionAccess(
                subRow
                    ? {
                          status: subRow.status as SubscriptionStatus,
                          expiresAt: subRow.expires_at ? String(subRow.expires_at) : null,
                      }
                    : null,
            )
        }
    } catch {
        // Fail open so transient subscription lookup errors never block dashboard rendering
        subscriptionAccess = null
    }

    const isCriticalSubscriptionState =
        subscriptionAccess !== null &&
        (subscriptionAccess.state === 'grace_read_only' ||
            subscriptionAccess.state === 'expired' ||
            subscriptionAccess.state === 'suspended')
    const showSubscriptionBanner =
        Boolean(subscriptionAccess?.shouldPromptRenewal) &&
        (canManageClinic || isCriticalSubscriptionState)

    const doctor: ShellDoctorProfile = {
        full_name: ctx.doctorName || 'Doctor',
        specialization: ctx.doctorSpecialization || merged.primary.shortLabel,
        clinic_name: ctx.clinic.name || APP_BRAND.name,
        clinic_id: ctx.clinicId,
        clinic_logo_url: ctx.clinic.logo_url,
        profile_photo_url: ctx.doctorPhotoUrl,
        role: ctx.role,
        timezone: ctx.clinic.timezone,
        locale: ctx.clinic.locale,
        currency: ctx.clinic.currency,
        enabled_modules: Array.from(merged.enabledNavModules),
        permissions: Array.from(ctx.permissions),
        memberships: ctx.memberships,
        is_platform_admin: isPlatformAdmin,
    }

    return (
        <div className="flex h-dvh min-h-dvh overflow-hidden bg-background print:block print:h-auto print:min-h-0 print:overflow-visible">
            <aside className="hidden md:block w-64 flex-shrink-0 print:hidden">
                <Sidebar doctor={doctor} />
            </aside>

            <div className="flex flex-col flex-1 min-w-0 overflow-hidden print:block print:overflow-visible">
                <div className="shrink-0 print:hidden">
                    <Header doctor={doctor} />
                    {showSubscriptionBanner && subscriptionAccess && (
                        <SubscriptionBanner
                            access={subscriptionAccess}
                            canManageClinic={canManageClinic}
                        />
                    )}
                </div>
                <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4 md:p-6 print:overflow-visible print:p-0">
                    {children}
                </main>
            </div>
        </div>
    )
}
