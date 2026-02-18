'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
    LayoutDashboard,
    Users,
    Calendar,
    Syringe, // Treatment
    Pill, // Medicine
    FileText, // Invoice
    Settings,
    LogOut,
    ImageIcon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

export const sidebarItems = [
    { icon: LayoutDashboard, label: 'Dashboard', href: '/dashboard' },
    { icon: Users, label: 'Patients', href: '/patients' },
    { icon: Calendar, label: 'Appointments', href: '/appointments' },
    { icon: Syringe, label: 'Treatments', href: '/treatments' },
    { icon: Pill, label: 'Medicines', href: '/medicines' }, // Or catalog
    { icon: ImageIcon, label: 'Gallery', href: '/results' },
    { icon: FileText, label: 'Billing', href: '/billing' },
    { icon: Settings, label: 'Settings', href: '/settings' },
]

export function Sidebar() {
    const pathname = usePathname()
    const router = useRouter()
    const supabase = createClient()

    const handleLogout = async () => {
        const { error } = await supabase.auth.signOut()
        if (error) {
            toast.error(error.message)
        } else {
            router.push('/login')
        }
    }

    return (
        <div className="flex flex-col h-full border-r bg-card">
            <div className="p-6 flex items-center gap-3">
                <Link href="/dashboard" className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-10 h-10 rounded-lg overflow-hidden shadow-sm bg-white">
                        <Image
                            src="/logo.png"
                            alt="SkinCare Logo"
                            width={40}
                            height={40}
                            className="object-contain"
                            priority
                            unoptimized
                        />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold bg-gradient-to-r from-teal-400 to-blue-500 bg-clip-text text-transparent leading-none">
                            SkinCare
                        </h1>
                        <p className="text-[10px] text-muted-foreground font-medium tracking-wider uppercase mt-1">
                            Clinic Management
                        </p>
                    </div>
                </Link>
            </div>
            <nav className="flex-1 px-4 space-y-2 overflow-y-auto">
                {sidebarItems.map((item) => {
                    const Icon = item.icon
                    const isActive = pathname.startsWith(item.href)
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            className={cn(
                                "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors",
                                isActive
                                    ? "bg-primary/10 text-primary hover:bg-primary/20"
                                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                            )}
                        >
                            <Icon className="w-5 h-5" />
                            {item.label}
                        </Link>
                    )
                })}
            </nav>
            <div className="p-4 border-t">
                <Button
                    variant="ghost"
                    className="w-full justify-start text-red-500 hover:text-red-600 hover:bg-red-500/10"
                    onClick={handleLogout}
                >
                    <LogOut className="w-5 h-5 mr-3" />
                    Logout
                </Button>
            </div>
        </div>
    )
}
