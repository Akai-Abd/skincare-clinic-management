'use client'

import { Search, Clock } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ModeToggle } from "@/components/ui/mode-toggle"
import { MobileSidebar } from './MobileSidebar'
import { NotificationDropdown } from './NotificationDropdown'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

function LiveTime() {
    const [time, setTime] = useState('')
    const [date, setDate] = useState('')

    useEffect(() => {
        const update = () => {
            const now = new Date()
            setTime(now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }))
            setDate(now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' }))
        }
        update()
        const id = setInterval(update, 10000)
        return () => clearInterval(id)
    }, [])

    return (
        <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-white/8 text-xs">
            <Clock className="w-3 h-3 text-teal-400 shrink-0" />
            <span className="font-semibold text-foreground">{time}</span>
            <span className="text-muted-foreground">{date}</span>
            <span className="text-[10px] font-medium text-teal-400 bg-teal-400/10 px-1.5 py-0.5 rounded-md">IST</span>
        </div>
    )
}

interface HeaderDoctor {
    full_name: string
    specialization: string
    clinic_name?: string
    clinic_logo_url?: string | null
    profile_photo_url?: string | null
}

function getInitials(name: string): string {
    return name
        .replace(/^Dr\.?\s+/i, '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(w => w[0]?.toUpperCase())
        .join('') || 'DR'
}

export function Header({ doctor }: { doctor?: HeaderDoctor }) {
    const router = useRouter()
    const doctorName = doctor?.full_name || 'Doctor'
    const specialization = doctor?.specialization || 'Dermatologist'
    const initials = getInitials(doctorName)

    return (
        <header className="relative flex items-center justify-between h-16 px-4 md:px-6 border-b border-white/8 bg-background/80 backdrop-blur-xl sticky top-0 z-50">
            {/* Gradient top border */}
            <div className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-teal-500 via-indigo-500 to-purple-500 opacity-70" />

            <div className="flex items-center gap-3 flex-1">
                <MobileSidebar clinicName={doctor?.clinic_name} clinicLogoUrl={doctor?.clinic_logo_url} />
                {/* Search */}
                <div className="relative w-full max-w-sm">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground transition-colors" />
                    <Input
                        type="search"
                        id="header-search"
                        placeholder="Search patients, treatments…"
                        className="w-full pl-9 pr-4 h-9 bg-white/5 border-white/10 rounded-xl focus-visible:ring-teal-500/50 focus-visible:border-teal-500/40 placeholder:text-muted-foreground/60 transition-all duration-200"
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                const target = e.target as HTMLInputElement
                                if (target.value) {
                                    router.push(`/patients?q=${encodeURIComponent(target.value)}`)
                                }
                            }
                        }}
                    />
                </div>
            </div>

            <div className="flex items-center gap-2 md:gap-3 ml-4">
                <LiveTime />

                {/* Notifications */}
                <NotificationDropdown />

                <ModeToggle />

                {/* Divider */}
                <div className="w-px h-6 bg-white/10 hidden md:block" />

                {/* Profile */}
                <div className="flex items-center gap-2.5 pl-1">
                    <div className="text-right hidden md:block">
                        <p className="text-sm font-semibold leading-none">{doctorName}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{specialization}</p>
                    </div>
                    <div className="relative">
                        <Avatar className="h-9 w-9 ring-2 ring-teal-400/40 hover:ring-teal-400/70 transition-all duration-300">
                            <AvatarImage src={doctor?.profile_photo_url || undefined} alt={doctorName} className="object-cover" />
                            <AvatarFallback className="bg-gradient-to-br from-teal-500 to-blue-600 text-white font-bold text-sm">{initials}</AvatarFallback>
                        </Avatar>
                        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 border-background shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
                    </div>
                </div>
            </div>
        </header>
    )
}
