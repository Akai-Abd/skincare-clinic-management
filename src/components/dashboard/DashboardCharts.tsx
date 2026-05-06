'use client'

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import dynamic from 'next/dynamic'

// Dynamically import heavy chart components to split the bundle and improve initial load time
const RevenueAreaChart = dynamic(() => import('./RevenueAreaChart').then(mod => mod.RevenueAreaChart), { 
    ssr: false, 
    loading: () => <div className="col-span-4 h-[350px] rounded-2xl bg-white/5 animate-pulse border border-white/10" /> 
})
const TreatmentBreakdownChart = dynamic(() => import('./TreatmentBreakdownChart').then(mod => mod.TreatmentBreakdownChart), { 
    ssr: false, 
    loading: () => <div className="col-span-3 h-[350px] rounded-2xl bg-white/5 animate-pulse border border-white/10" /> 
})
const PatientGrowthChart = dynamic(() => import('./PatientGrowthChart').then(mod => mod.PatientGrowthChart), { 
    ssr: false, 
    loading: () => <div className="h-[300px] rounded-2xl bg-white/5 animate-pulse border border-white/10" /> 
})
const AppointmentHeatmap = dynamic(() => import('./AppointmentHeatmap').then(mod => mod.AppointmentHeatmap), { 
    ssr: false, 
    loading: () => <div className="h-[300px] rounded-2xl bg-white/5 animate-pulse border border-white/10" /> 
})
const TopTreatmentsChart = dynamic(() => import('./TopTreatmentsChart').then(mod => mod.TopTreatmentsChart), { 
    ssr: false, 
    loading: () => <div className="h-[300px] rounded-2xl bg-white/5 animate-pulse border border-white/10" /> 
})
import { Treatment, Patient } from "@/types"
import { format, parseISO, formatDistanceToNow } from "date-fns"
import { Calendar, Clock, ArrowRight, Activity } from "lucide-react"
import Link from "next/link"

interface InvoiceData {
    total: number
    invoice_date: string
}

interface AppointmentData {
    appointment_date: string
    appointment_time?: string
    type?: string
    status?: string
    patients?: { full_name: string; profile_photo_url?: string }
}

interface PatientData {
    created_at: string
}

interface DashboardChartsProps {
    recentTreatments: (Treatment & { patient: Patient })[]
    allTreatments: Treatment[]
    invoices: InvoiceData[]
    appointments: AppointmentData[]
    upcomingAppointments: AppointmentData[]
    patients: PatientData[]
}

function getStatusColor(status?: string) {
    switch (status?.toLowerCase()) {
        case 'confirmed': return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
        case 'pending': return 'bg-amber-500/10 text-amber-400 border-amber-500/20'
        case 'cancelled': return 'bg-rose-500/10 text-rose-400 border-rose-500/20'
        case 'completed': return 'bg-blue-500/10 text-blue-400 border-blue-500/20'
        default: return 'bg-white/5 text-muted-foreground border-white/10'
    }
}

function getTimeToApt(dateStr: string, timeStr?: string) {
    try {
        const base = parseISO(dateStr)
        if (timeStr) {
            const [h, m] = timeStr.split(':').map(Number)
            base.setHours(h, m, 0, 0)
        }
        return formatDistanceToNow(base, { addSuffix: true })
    } catch { return '' }
}

export function DashboardCharts({
    recentTreatments,
    allTreatments,
    invoices,
    appointments,
    upcomingAppointments,
    patients,
}: DashboardChartsProps) {
    return (
        <div className="space-y-4">
            {/* Row 1: Primary Charts */}
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
                <RevenueAreaChart invoices={invoices} treatments={allTreatments} />
                <TreatmentBreakdownChart treatments={allTreatments} />
            </div>

            {/* Row 2: Secondary Insights */}
            <div className="grid gap-4 md:grid-cols-3">
                <PatientGrowthChart patients={patients} />
                <AppointmentHeatmap appointments={appointments} />
                <TopTreatmentsChart treatments={allTreatments} />
            </div>

            {/* Row 3: Activity Feed */}
            <div className="grid gap-4 md:grid-cols-2">
                {/* Recent Treatments */}
                <div
                    className="rounded-2xl overflow-hidden animate-float-up"
                    style={{ animationDelay: '200ms', animationFillMode: 'both', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', backdropFilter: 'blur(16px)', boxShadow: 'var(--card-shadow)' }}
                >
                    <div className="p-5">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h3 className="text-base font-bold bg-gradient-to-r from-indigo-400 to-violet-400 bg-clip-text text-transparent">Recent Treatments</h3>
                                <p className="text-xs text-muted-foreground mt-0.5">Latest procedures performed</p>
                            </div>
                            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-500/10">
                                <Activity className="w-4 h-4 text-indigo-400" />
                            </div>
                        </div>

                        <div className="space-y-3">
                            {recentTreatments.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-8 text-center">
                                    <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mb-3">
                                        <Activity className="w-5 h-5 text-muted-foreground/50" />
                                    </div>
                                    <p className="text-sm text-muted-foreground">No treatments recorded yet.</p>
                                </div>
                            ) : (
                                recentTreatments.map((treatment, i) => (
                                    <div
                                        key={i}
                                        className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/5 transition-colors group cursor-pointer"
                                    >
                                        <Avatar className="h-9 w-9 ring-1 ring-white/10 shrink-0">
                                            <AvatarImage src={treatment.patient?.profile_photo_url} />
                                            <AvatarFallback className="bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs">
                                                {treatment.patient?.full_name?.substring(0, 2).toUpperCase() || "PT"}
                                            </AvatarFallback>
                                        </Avatar>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium truncate group-hover:text-indigo-400 transition-colors">
                                                {treatment.patient?.full_name || "Unknown Patient"}
                                            </p>
                                            <p className="text-xs text-muted-foreground truncate">{treatment.treatment_name}</p>
                                        </div>
                                        <div className="shrink-0 flex flex-col items-end gap-1">
                                            <span className="text-sm font-bold text-indigo-400">+₹{(treatment.cost || 0).toLocaleString('en-IN')}</span>
                                            {treatment.treatment_date && (
                                                <span className="text-[10px] text-muted-foreground">{format(parseISO(treatment.treatment_date), 'dd MMM')}</span>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        <Link
                            href="/treatments"
                            className="flex items-center justify-center gap-1.5 mt-4 pt-3 border-t border-white/6 text-xs text-muted-foreground hover:text-indigo-400 transition-colors group"
                        >
                            View all treatments
                            <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                        </Link>
                    </div>
                </div>

                {/* Upcoming Appointments */}
                <div
                    className="rounded-2xl overflow-hidden animate-float-up"
                    style={{ animationDelay: '250ms', animationFillMode: 'both', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', backdropFilter: 'blur(16px)', boxShadow: 'var(--card-shadow)' }}
                >
                    <div className="p-5">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h3 className="text-base font-bold bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">Upcoming Appointments</h3>
                                <p className="text-xs text-muted-foreground mt-0.5">Next scheduled visits</p>
                            </div>
                            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-cyan-500/10">
                                <Calendar className="w-4 h-4 text-cyan-400" />
                            </div>
                        </div>

                        <div className="space-y-3">
                            {upcomingAppointments.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-8 text-center">
                                    <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mb-3">
                                        <Calendar className="w-5 h-5 text-muted-foreground/50" />
                                    </div>
                                    <p className="text-sm text-muted-foreground">No upcoming appointments.</p>
                                </div>
                            ) : (
                                upcomingAppointments.map((apt, i) => (
                                    <div key={i} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/5 transition-colors group">
                                        <Avatar className="h-9 w-9 ring-1 ring-white/10 shrink-0">
                                            <AvatarImage src={apt.patients?.profile_photo_url} />
                                            <AvatarFallback className="bg-gradient-to-br from-cyan-500 to-blue-600 text-white font-bold text-xs">
                                                {apt.patients?.full_name?.substring(0, 2).toUpperCase() || "PT"}
                                            </AvatarFallback>
                                        </Avatar>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium truncate group-hover:text-cyan-400 transition-colors">
                                                {apt.patients?.full_name || "Patient"}
                                            </p>
                                            <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                                                <Calendar className="h-3 w-3 shrink-0" />
                                                <span>{apt.appointment_date ? format(new Date(apt.appointment_date), "dd MMM") : ""}</span>
                                                {apt.appointment_time && (
                                                    <>
                                                        <Clock className="h-3 w-3 shrink-0" />
                                                        <span>{apt.appointment_time.substring(0, 5)}</span>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                        <div className="shrink-0 flex flex-col items-end gap-1">
                                            <Badge className={`text-[10px] border px-2 py-0.5 font-medium ${getStatusColor(apt.status)}`} variant="outline">
                                                {apt.status || apt.type || "Visit"}
                                            </Badge>
                                            {apt.appointment_date && (
                                                <span className="text-[10px] text-muted-foreground">{getTimeToApt(apt.appointment_date, apt.appointment_time)}</span>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        <Link
                            href="/appointments/new"
                            className="flex items-center justify-center gap-1.5 mt-4 pt-3 border-t border-white/6 text-xs text-muted-foreground hover:text-cyan-400 transition-colors group"
                        >
                            Schedule new appointment
                            <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    )
}
