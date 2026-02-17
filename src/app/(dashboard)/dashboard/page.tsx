import { createClient } from "@/lib/supabase/server"
import { DashboardCharts } from "@/components/dashboard/DashboardCharts"
import Link from "next/link"
import { Users, Calendar, Syringe, DollarSign } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { format, subMonths, isSameMonth } from "date-fns"

export default async function DashboardPage() {
    const supabase = await createClient()

    // Get today's date in IST (India Standard Time)
    const today = new Date()
    const options: Intl.DateTimeFormatOptions = {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }
    // format returns dd/mm/yyyy or similar depending on locale, so we specific parts
    const formatter = new Intl.DateTimeFormat('en-CA', { ...options, calendar: 'gregory' }) // en-CA is yyyy-mm-dd
    const formattedToday = formatter.format(today)

    // Parallel data fetching
    const [
        { count: totalPatients },
        { count: appointmentsToday },
        { count: totalTreatments },
        { data: invoices },
        { data: treatments },
        { data: recentTreatments }
    ] = await Promise.all([
        supabase.from('patients').select('*', { count: 'exact', head: true }),
        supabase.from('appointments').select('*', { count: 'exact', head: true }).eq('appointment_date', formattedToday),
        supabase.from('treatments').select('*', { count: 'exact', head: true }),
        supabase.from('invoices').select('total'),
        supabase.from('treatments').select('treatment_date, cost, treatment_name').order('treatment_date', { ascending: true }),
        supabase.from('treatments').select('*, patient:patients(*)').order('treatment_date', { ascending: false }).limit(5)
    ])

    // Calculate details
    const totalRevenue = invoices?.reduce((sum, invoice) => sum + (invoice.total || 0), 0) || 0



    return (
        <div className="space-y-6">
            <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-teal-400 to-blue-500 bg-clip-text text-transparent">Dashboard</h1>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Link href="/patients">
                    <Card className="border-t-4 border-teal-400 bg-gradient-to-br from-background to-muted/20 hover:scale-105 transition-transform cursor-pointer">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Total Patients</CardTitle>
                            <Users className="h-4 w-4 text-teal-400" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold bg-gradient-to-r from-teal-400 to-emerald-400 bg-clip-text text-transparent">{totalPatients || 0}</div>
                            <p className="text-xs text-muted-foreground">Registered patients</p>
                        </CardContent>
                    </Card>
                </Link>
                <Link href="/appointments">
                    <Card className="border-t-4 border-blue-500 bg-gradient-to-br from-background to-muted/20 hover:scale-105 transition-transform cursor-pointer">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Appointments</CardTitle>
                            <Calendar className="h-4 w-4 text-blue-500" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold bg-gradient-to-r from-blue-400 to-indigo-500 bg-clip-text text-transparent">{appointmentsToday || 0}</div>
                            <p className="text-xs text-muted-foreground">For today</p>
                        </CardContent>
                    </Card>
                </Link>
                <Link href="/treatments">
                    <Card className="border-t-4 border-purple-500 bg-gradient-to-br from-background to-muted/20 hover:scale-105 transition-transform cursor-pointer">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Treatments</CardTitle>
                            <Syringe className="h-4 w-4 text-purple-500" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold bg-gradient-to-r from-purple-400 to-pink-500 bg-clip-text text-transparent">{totalTreatments || 0}</div>
                            <p className="text-xs text-muted-foreground">Total performed</p>
                        </CardContent>
                    </Card>
                </Link>
                <Link href="/billing">
                    <Card className="border-t-4 border-orange-500 bg-gradient-to-br from-background to-muted/20 hover:scale-105 transition-transform cursor-pointer">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Revenue</CardTitle>
                            <DollarSign className="h-4 w-4 text-orange-500" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold bg-gradient-to-r from-orange-400 to-red-500 bg-clip-text text-transparent">
                                {new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(totalRevenue)}
                            </div>
                            <p className="text-xs text-muted-foreground">Total revenue</p>
                        </CardContent>
                    </Card>
                </Link>
            </div>

            <DashboardCharts
                recentTreatments={recentTreatments || []}
                allTreatments={treatments || []}
            />
        </div>
    )
}
