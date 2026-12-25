import type { Metadata } from "next"
import { createClient, getAuthUser } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { getDefaultRouteForRole } from "@/lib/auth/permissions"
import { redirect } from "next/navigation"
import { extractStoragePath, getSignedAssetUrls } from "@/lib/storage-urls"
import { DashboardCharts } from "@/components/dashboard/DashboardCharts"
import Link from "next/link"
import { KPICard } from "@/components/dashboard/KPICard"
import { WelcomeBanner } from "@/components/dashboard/WelcomeBanner"
import { QuickActions } from "@/components/dashboard/QuickActions"
import {
    subMonths, subWeeks, startOfWeek, endOfWeek,
    getMonth, getYear, parseISO
} from "date-fns"
import { formatDateInTimeZone } from "@/lib/utils"

export const metadata: Metadata = { title: "Dashboard" }

export default async function DashboardPage() {
    const [supabase, user, ctx] = await Promise.all([
        createClient(),
        getAuthUser(),
        getActiveClinicContext(),
    ])
    if (!ctx) redirect('/onboarding')

    const roleHome = getDefaultRouteForRole(ctx.role)
    if (roleHome !== '/dashboard') redirect(roleHome)

    const today = new Date()
    const tz = ctx.clinic.timezone
    const formattedToday = formatDateInTimeZone(today, tz)

    // 6-month window bounds the treatments query used by TopTreatmentsChart
    const sixMonthWindow = subMonths(today, 6)
    const sixMonthWindowStr = formatDateInTimeZone(sixMonthWindow, tz)
    const trendWindow = subMonths(today, 2)
    const trendWindowStr = formatDateInTimeZone(trendWindow, tz)

    const [
        { count: totalPatients },
        { count: appointmentsToday },
        { count: totalTreatments },
        { data: treatments },
        { data: recentTreatments },
        { data: allAppointments },
        { data: upcomingAppointments },
        { data: patients },
    ] = await Promise.all([
        supabase.from('patients').select('*', { count: 'exact', head: true }).eq('clinic_id', ctx.clinicId),
        supabase.from('appointments').select('*', { count: 'exact', head: true }).eq('clinic_id', ctx.clinicId).eq('appointment_date', formattedToday),
        supabase.from('treatments').select('*', { count: 'exact', head: true }).eq('clinic_id', ctx.clinicId),
        supabase.from('treatments').select('treatment_date, treatment_name').eq('clinic_id', ctx.clinicId).gte('treatment_date', sixMonthWindowStr).order('treatment_date', { ascending: false }).limit(1000),
        supabase.from('treatments').select('id, treatment_date, treatment_name, patient:patients(full_name, profile_photo_url)').eq('clinic_id', ctx.clinicId).order('treatment_date', { ascending: false }).limit(5),
        supabase.from('appointments').select('appointment_date').eq('clinic_id', ctx.clinicId).gte('appointment_date', trendWindowStr).lte('appointment_date', formattedToday).order('appointment_date', { ascending: false }).limit(1000),
        supabase.from('appointments').select('appointment_date, appointment_time, type, status, patients(full_name, profile_photo_url)').eq('clinic_id', ctx.clinicId).gte('appointment_date', formattedToday).order('appointment_date', { ascending: true }).limit(5),
        supabase.from('patients').select('created_at').eq('clinic_id', ctx.clinicId).gte('created_at', trendWindow.toISOString()).order('created_at', { ascending: false }).limit(1000),
    ])

    const doctorName = ctx.doctorName || user?.user_metadata?.full_name || 'Doctor'

    // Resolve signed URLs for patient avatars on recent treatments & upcoming appointments
    const prefixes = [ctx.clinicId, ctx.userId]
    const rawPhotoRefs = [
        ...(recentTreatments || []).map(t => (t.patient as unknown as { profile_photo_url?: string } | null)?.profile_photo_url),
        ...(upcomingAppointments || []).map(a => (a.patients as unknown as { profile_photo_url?: string } | null)?.profile_photo_url),
    ].filter((v): v is string => Boolean(v))
    const extractedPaths = rawPhotoRefs
        .map(v => extractStoragePath(v, 'patient-photos'))
        .filter((p): p is string => Boolean(p))
    const signedMap = await getSignedAssetUrls(supabase, 'patient-photos', extractedPaths, prefixes, 300)
    const resolvePhoto = (raw?: string | null) => {
        if (!raw) return undefined
        const p = extractStoragePath(raw, 'patient-photos')
        return p ? (signedMap.get(p) ?? undefined) : undefined
    }

    const signedRecentTreatments = (recentTreatments || []).map(t => {
        const patient = t.patient as unknown as { full_name: string; profile_photo_url?: string } | null
        return {
            ...t,
            patient: patient ? { ...patient, profile_photo_url: resolvePhoto(patient.profile_photo_url) } : patient,
        }
    })
    const signedUpcomingAppointments = (upcomingAppointments || []).map(a => {
        const patient = a.patients as unknown as { full_name: string; profile_photo_url?: string } | null
        return {
            ...a,
            patients: patient ? { ...patient, profile_photo_url: resolvePhoto(patient.profile_photo_url) } : patient,
        }
    })

    // Sparklines + trend calculations anchored in ctx.clinic.timezone calendar date
    const now = parseISO(formattedToday)
    const currentMonth = getMonth(now)
    const currentYear = getYear(now)
    const lastMonth = subMonths(now, 1)
    const lastMonthNum = getMonth(lastMonth)
    const lastMonthYear = getYear(lastMonth)

    const mkWeekly = (data: Record<string, unknown>[], dateKey: string) =>
        Array.from({ length: 7 }, (_, i) => {
            const ws = startOfWeek(subWeeks(now, 6 - i), { weekStartsOn: 1 })
            const we = endOfWeek(ws, { weekStartsOn: 1 })
            const filtered = (data || []).filter(d => {
                const raw = d[dateKey] as string | undefined
                if (!raw) return false
                const dt = parseISO(raw)
                return dt >= ws && dt <= we
            })
            return filtered.length
        })

    const patientDates = (patients || []).map(p => ({
        created_at: formatDateInTimeZone(parseISO(p.created_at), tz),
    }))
    const patientSparkline = mkWeekly(patientDates as Record<string, unknown>[], 'created_at')
    const appointmentSparkline = mkWeekly((allAppointments || []) as Record<string, unknown>[], 'appointment_date')
    const treatmentSparkline = mkWeekly((treatments || []) as Record<string, unknown>[], 'treatment_date')

    const trendPct = (thisM: number, lastM: number) =>
        lastM > 0 ? Math.round(((thisM - lastM) / lastM) * 100) : (thisM > 0 ? 100 : 0)

    const patientsThisMonth = patientDates.filter(p => { const d = parseISO(p.created_at); return getMonth(d) === currentMonth && getYear(d) === currentYear }).length
    const patientsLastMonth = patientDates.filter(p => { const d = parseISO(p.created_at); return getMonth(d) === lastMonthNum && getYear(d) === lastMonthYear }).length

    const aptsThisMonth = (allAppointments || []).filter(a => { const d = parseISO(a.appointment_date); return getMonth(d) === currentMonth && getYear(d) === currentYear }).length
    const aptsLastMonth = (allAppointments || []).filter(a => { const d = parseISO(a.appointment_date); return getMonth(d) === lastMonthNum && getYear(d) === lastMonthYear }).length

    const txThisMonth = (treatments || []).filter(t => { const d = parseISO(t.treatment_date); return getMonth(d) === currentMonth && getYear(d) === currentYear }).length
    const txLastMonth = (treatments || []).filter(t => { const d = parseISO(t.treatment_date); return getMonth(d) === lastMonthNum && getYear(d) === lastMonthYear }).length

    const kpiCards = [
        {
            title: "Total Patients",
            value: totalPatients || 0,
            subtitle: "Registered patients",
            icon: "Users",
            trend: trendPct(patientsThisMonth, patientsLastMonth),
            sparklineData: patientSparkline,
            gradientFrom: "from-teal-400",
            gradientTo: "to-emerald-400",
            borderColor: "border-teal-400",
            glowColor: "0 0 28px rgba(45,212,191,0.35)",
            href: "/patients",
        },
        {
            title: "Appointments",
            value: appointmentsToday || 0,
            subtitle: "For today",
            icon: "Calendar",
            trend: trendPct(aptsThisMonth, aptsLastMonth),
            sparklineData: appointmentSparkline,
            gradientFrom: "from-blue-400",
            gradientTo: "to-indigo-500",
            borderColor: "border-blue-500",
            glowColor: "0 0 28px rgba(59,130,246,0.35)",
            href: "/appointments",
        },
        {
            title: "Treatments",
            value: totalTreatments || 0,
            subtitle: "Total performed",
            icon: "Syringe",
            trend: trendPct(txThisMonth, txLastMonth),
            sparklineData: treatmentSparkline,
            gradientFrom: "from-purple-400",
            gradientTo: "to-pink-500",
            borderColor: "border-purple-500",
            glowColor: "0 0 28px rgba(168,85,247,0.35)",
            href: "/treatments",
        },
    ]

    return (
        <div className="space-y-5 animate-fade-in">
            {/* Welcome Banner */}
            <WelcomeBanner doctorName={doctorName || 'Doctor'} />

            {/* Quick Actions */}
            <QuickActions />

            {/* KPI Cards */}
            <div className="grid gap-4 md:grid-cols-3">
                {kpiCards.map((card, i) => (
                    <Link key={card.href} href={card.href} style={{ animationDelay: `${i * 60}ms` }}>
                        <KPICard
                            title={card.title}
                            value={card.value}
                            subtitle={card.subtitle}
                            icon={card.icon}
                            trend={card.trend}
                            sparklineData={card.sparklineData}
                            gradientFrom={card.gradientFrom}
                            gradientTo={card.gradientTo}
                            borderColor={card.borderColor}
                            glowColor={card.glowColor}
                        />
                    </Link>
                ))}
            </div>

            {/* Charts */}
            <DashboardCharts
                recentTreatments={signedRecentTreatments as unknown as Parameters<typeof DashboardCharts>[0]['recentTreatments']}
                allTreatments={(treatments || []) as unknown as Parameters<typeof DashboardCharts>[0]['allTreatments']}
                upcomingAppointments={signedUpcomingAppointments as unknown as Parameters<typeof DashboardCharts>[0]['upcomingAppointments']}
            />
        </div>
    )
}
