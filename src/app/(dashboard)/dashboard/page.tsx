import type { Metadata } from "next"
import { createClient, getAuthUser } from "@/lib/supabase/server"
import { DashboardCharts } from "@/components/dashboard/DashboardCharts"
import Link from "next/link"
import { KPICard } from "@/components/dashboard/KPICard"
import { WelcomeBanner } from "@/components/dashboard/WelcomeBanner"
import { QuickActions } from "@/components/dashboard/QuickActions"
import {
    subMonths, subWeeks, startOfWeek, endOfWeek,
    getMonth, getYear, parseISO
} from "date-fns"
import { formatISTDate } from "@/lib/utils"

export const metadata: Metadata = { title: "Dashboard" }

export default async function DashboardPage() {
    const [supabase, user] = await Promise.all([
        createClient(),
        getAuthUser(),
    ])

    const today = new Date()
    const formattedToday = formatISTDate(today)

    // 6-month window matches KPI card subtitle and RevenueAreaChart
    const sixMonthWindow = subMonths(today, 6)
    const sixMonthWindowStr = formatISTDate(sixMonthWindow)
    const trendWindow = subMonths(today, 2)
    const trendWindowStr = formatISTDate(trendWindow)

    const docPromise = (!user?.user_metadata?.full_name && user?.id)
        ? supabase.from('doctors').select('full_name').eq('id', user.id).maybeSingle()
        : Promise.resolve({ data: null })

    const [
        { count: totalPatients },
        { count: appointmentsToday },
        { count: totalTreatments },
        { data: invoices },
        { data: treatments },
        { data: recentTreatments },
        { data: allAppointments },
        { data: upcomingAppointments },
        { data: patients },
        docResult,
    ] = await Promise.all([
        supabase.from('patients').select('*', { count: 'exact', head: true }),
        supabase.from('appointments').select('*', { count: 'exact', head: true }).eq('appointment_date', formattedToday),
        supabase.from('treatments').select('*', { count: 'exact', head: true }),
        supabase.from('invoices').select('total, invoice_date, status, payment_status').gte('invoice_date', sixMonthWindowStr).order('invoice_date', { ascending: false }),
        supabase.from('treatments').select('treatment_date, cost, treatment_name, skin_concern').gte('treatment_date', sixMonthWindowStr).order('treatment_date', { ascending: false }),
        supabase.from('treatments').select('id, treatment_date, treatment_name, cost, patient:patients(full_name, profile_photo_url)').order('treatment_date', { ascending: false }).limit(5),
        supabase.from('appointments').select('appointment_date').gte('appointment_date', trendWindowStr).order('appointment_date', { ascending: false }),
        supabase.from('appointments').select('appointment_date, appointment_time, type, status, patients(full_name, profile_photo_url)').gte('appointment_date', formattedToday).order('appointment_date', { ascending: true }).limit(5),
        supabase.from('patients').select('created_at').gte('created_at', trendWindow.toISOString()).order('created_at', { ascending: false }),
        docPromise,
    ])

    const doctorName = user?.user_metadata?.full_name || docResult?.data?.full_name || 'Doctor'

    const paidInvoices = (invoices || []).filter(inv => inv.status === 'paid' || inv.payment_status === 'paid')
    const totalRevenue = paidInvoices.reduce((sum, inv) => sum + (inv.total || 0), 0)

    // Sparklines + trend calculations anchored in Asia/Kolkata calendar date
    const now = parseISO(formattedToday)
    const currentMonth = getMonth(now)
    const currentYear = getYear(now)
    const lastMonth = subMonths(now, 1)
    const lastMonthNum = getMonth(lastMonth)
    const lastMonthYear = getYear(lastMonth)

    const mkWeekly = (data: Record<string, unknown>[], dateKey: string, isRevenue = false) =>
        Array.from({ length: 7 }, (_, i) => {
            const ws = startOfWeek(subWeeks(now, 6 - i), { weekStartsOn: 1 })
            const we = endOfWeek(ws, { weekStartsOn: 1 })
            const filtered = (data || []).filter(d => {
                const raw = d[dateKey] as string | undefined
                if (!raw) return false
                const dt = parseISO(raw)
                return dt >= ws && dt <= we
            })
            return isRevenue ? filtered.reduce((s, d) => s + ((d.total as number) || 0), 0) : filtered.length
        })

    const patientSparkline = mkWeekly((patients || []) as Record<string, unknown>[], 'created_at')
    const appointmentSparkline = mkWeekly((allAppointments || []) as Record<string, unknown>[], 'appointment_date')
    const treatmentSparkline = mkWeekly((treatments || []) as Record<string, unknown>[], 'treatment_date')
    const revenueSparkline = mkWeekly(paidInvoices as Record<string, unknown>[], 'invoice_date', true)

    const trendPct = (thisM: number, lastM: number) =>
        lastM > 0 ? Math.round(((thisM - lastM) / lastM) * 100) : (thisM > 0 ? 100 : 0)

    const patientsThisMonth = (patients || []).filter(p => { const d = parseISO(p.created_at); return getMonth(d) === currentMonth && getYear(d) === currentYear }).length
    const patientsLastMonth = (patients || []).filter(p => { const d = parseISO(p.created_at); return getMonth(d) === lastMonthNum && getYear(d) === lastMonthYear }).length

    const aptsThisMonth = (allAppointments || []).filter(a => { const d = parseISO(a.appointment_date); return getMonth(d) === currentMonth && getYear(d) === currentYear }).length
    const aptsLastMonth = (allAppointments || []).filter(a => { const d = parseISO(a.appointment_date); return getMonth(d) === lastMonthNum && getYear(d) === lastMonthYear }).length

    const txThisMonth = (treatments || []).filter(t => { const d = parseISO(t.treatment_date); return getMonth(d) === currentMonth && getYear(d) === currentYear }).length
    const txLastMonth = (treatments || []).filter(t => { const d = parseISO(t.treatment_date); return getMonth(d) === lastMonthNum && getYear(d) === lastMonthYear }).length

    const revThisMonth = paidInvoices.filter(inv => { if (!inv.invoice_date) return false; const d = parseISO(inv.invoice_date); return getMonth(d) === currentMonth && getYear(d) === currentYear }).reduce((s, inv) => s + (inv.total || 0), 0)
    const revLastMonth = paidInvoices.filter(inv => { if (!inv.invoice_date) return false; const d = parseISO(inv.invoice_date); return getMonth(d) === lastMonthNum && getYear(d) === lastMonthYear }).reduce((s, inv) => s + (inv.total || 0), 0)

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
        {
            title: "Revenue",
            value: totalRevenue,
            subtitle: "Last 6 months",
            icon: "IndianRupee",
            trend: trendPct(revThisMonth, revLastMonth),
            sparklineData: revenueSparkline,
            gradientFrom: "from-amber-400",
            gradientTo: "to-orange-500",
            borderColor: "border-amber-500",
            glowColor: "0 0 28px rgba(251,191,36,0.35)",
            href: "/billing",
        },
    ]

    const formatINR = (v: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 }).format(v)

    return (
        <div className="space-y-5 animate-fade-in">
            {/* Welcome Banner */}
            <WelcomeBanner doctorName={doctorName || 'Doctor'} />

            {/* Quick Actions */}
            <QuickActions />

            {/* KPI Cards */}
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                {kpiCards.map((card, i) => (
                    <Link key={card.href} href={card.href} style={{ animationDelay: `${i * 60}ms` }}>
                        <KPICard
                            title={card.title}
                            value={card.title === "Revenue" ? formatINR(card.value as number) : card.value}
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
                recentTreatments={(recentTreatments || []) as unknown as Parameters<typeof DashboardCharts>[0]['recentTreatments']}
                allTreatments={(treatments || []) as unknown as Parameters<typeof DashboardCharts>[0]['allTreatments']}
                invoices={paidInvoices}
                upcomingAppointments={(upcomingAppointments || []) as unknown as Parameters<typeof DashboardCharts>[0]['upcomingAppointments']}
            />
        </div>
    )
}
