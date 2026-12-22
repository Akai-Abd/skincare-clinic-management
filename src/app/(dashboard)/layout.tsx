import { Sidebar } from "@/components/app/Sidebar"
import { Header } from "@/components/app/Header"
import { createClient, getAuthUser } from "@/lib/supabase/server"
import { redirect } from "next/navigation"

export interface ShellDoctorProfile {
    full_name: string
    specialization: string
    clinic_name: string
    clinic_logo_url?: string | null
    profile_photo_url?: string | null
}

export default async function DashboardLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const [supabase, authUser] = await Promise.all([
        createClient(),
        getAuthUser(),
    ])

    // Enforce strict authentication
    if (!authUser) {
        return redirect("/login")
    }

    const { data: docRow } = await supabase
        .from('doctors')
        .select('full_name, specialization, clinic_name, clinic_logo_url, profile_photo_url')
        .eq('id', authUser.id)
        .maybeSingle()

    const doctor: ShellDoctorProfile = {
        full_name: docRow?.full_name || authUser.user_metadata?.full_name || 'Doctor',
        specialization: docRow?.specialization || 'Dermatologist',
        clinic_name: docRow?.clinic_name || 'SkinCare Clinic',
        clinic_logo_url: docRow?.clinic_logo_url || null,
        profile_photo_url: docRow?.profile_photo_url || null,
    }

    return (
        <div className="flex h-screen overflow-hidden bg-background">
            {/* Sidebar */}
            <aside className="hidden md:block w-64 flex-shrink-0">
                <Sidebar doctor={doctor} />
            </aside>

            {/* Main Content */}
            <div className="flex flex-col flex-1 overflow-hidden">
                <Header doctor={doctor} />
                <main className="flex-1 overflow-y-auto p-6">
                    {children}
                </main>
            </div>
        </div>
    )
}
