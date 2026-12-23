'use client'

import { Search, Clock, Building2, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ModeToggle } from '@/components/ui/mode-toggle'
import { MobileSidebar } from './MobileSidebar'
import { NotificationDropdown } from './NotificationDropdown'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getInitials, getTimeZoneShortLabel } from '@/lib/utils'
import { APP_BRAND } from '@/lib/brand'
import { switchActiveClinic } from '@/actions/clinic'
import { toast } from 'sonner'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'

function LiveTime({ timeZone, locale }: { timeZone: string; locale: string }) {
    const [time, setTime] = useState('')
    const [date, setDate] = useState('')
    const tzLabel = getTimeZoneShortLabel(timeZone)

    useEffect(() => {
        const update = () => {
            const now = new Date()
            try {
                setTime(now.toLocaleTimeString(locale, { timeZone, hour: '2-digit', minute: '2-digit' }))
                setDate(now.toLocaleDateString(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short' }))
            } catch {
                setTime(now.toLocaleTimeString(APP_BRAND.defaultLocale, { timeZone: APP_BRAND.defaultTimeZone, hour: '2-digit', minute: '2-digit' }))
                setDate(now.toLocaleDateString(APP_BRAND.defaultLocale, { timeZone: APP_BRAND.defaultTimeZone, weekday: 'short', day: 'numeric', month: 'short' }))
            }
        }
        update()
        const id = setInterval(update, 10000)
        return () => clearInterval(id)
    }, [timeZone, locale])

    return (
        <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-white/8 text-xs">
            <Clock className="w-3 h-3 text-teal-400 shrink-0" />
            <span className="font-semibold text-foreground">{time}</span>
            <span className="text-muted-foreground">{date}</span>
            <span className="text-[10px] font-medium text-teal-400 bg-teal-400/10 px-1.5 py-0.5 rounded-md">{tzLabel}</span>
        </div>
    )
}

interface ClinicOption {
    clinicId: string
    clinicName: string
    role: string
}

interface HeaderDoctor {
    full_name: string
    specialization: string
    clinic_id?: string
    clinic_name?: string
    clinic_logo_url?: string | null
    profile_photo_url?: string | null
    role?: string
    timezone?: string
    locale?: string
    enabled_modules?: string[]
    permissions?: string[]
    memberships?: ClinicOption[]
    is_platform_admin?: boolean
}

export function Header({ doctor }: { doctor?: HeaderDoctor }) {
    const router = useRouter()
    const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
    const doctorName = doctor?.full_name || 'Doctor'
    const specialization = doctor?.specialization || 'Physician'
    const initials = getInitials(doctorName)
    const timeZone = doctor?.timezone || APP_BRAND.defaultTimeZone
    const locale = doctor?.locale || APP_BRAND.defaultLocale
    const memberships = doctor?.memberships ?? []

    async function handleSwitchClinic(nextClinicId: string) {
        const res = await switchActiveClinic(nextClinicId)
        if (!res.success) {
            toast.error(res.error || 'Could not switch hospital')
            return
        }
        toast.success('Switched hospital workspace')
        router.refresh()
    }

    return (
        <header className="relative flex items-center justify-between gap-2 h-16 px-3 sm:px-4 md:px-6 border-b border-white/8 bg-background/80 backdrop-blur-xl sticky top-0 z-50 shrink-0">
            <div className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-teal-500 via-indigo-500 to-purple-500 opacity-70" />

            <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                <MobileSidebar
                    clinicId={doctor?.clinic_id}
                    clinicName={doctor?.clinic_name}
                    clinicLogoUrl={doctor?.clinic_logo_url}
                    role={doctor?.role}
                    enabledModules={doctor?.enabled_modules}
                    permissions={doctor?.permissions}
                    memberships={memberships}
                    isPlatformAdmin={Boolean(doctor?.is_platform_admin)}
                />
                <div className="relative hidden sm:block w-full max-w-sm">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground transition-colors" />
                    <Input
                        type="search"
                        id="header-search"
                        placeholder="Search patients, encounters, procedures…"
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
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="sm:hidden h-9 w-9 rounded-xl bg-white/5 border border-white/8 shrink-0"
                    aria-label="Open search"
                    onClick={() => setMobileSearchOpen(true)}
                >
                    <Search className="h-4 w-4 text-muted-foreground" />
                </Button>
                {mobileSearchOpen && (
                    <div className="absolute inset-0 z-50 flex items-center gap-2 bg-background/95 backdrop-blur-xl px-3 sm:hidden">
                        <div className="relative flex-1 min-w-0">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="search"
                                id="header-search-mobile"
                                autoFocus
                                placeholder="Search patients…"
                                className="w-full pl-9 pr-3 h-10 bg-white/5 border-white/10 rounded-xl focus-visible:ring-teal-500/50"
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        const target = e.target as HTMLInputElement
                                        if (target.value) {
                                            router.push(`/patients?q=${encodeURIComponent(target.value)}`)
                                            setMobileSearchOpen(false)
                                        }
                                    } else if (e.key === 'Escape') {
                                        setMobileSearchOpen(false)
                                    }
                                }}
                            />
                        </div>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Close search"
                            onClick={() => setMobileSearchOpen(false)}
                        >
                            <X className="h-5 w-5" />
                        </Button>
                    </div>
                )}
                {memberships.length > 1 && doctor?.clinic_id && (
                    <div className="hidden xl:flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
                        <Select value={doctor.clinic_id} onValueChange={handleSwitchClinic}>
                            <SelectTrigger className="h-9 w-[200px] bg-white/5 border-white/10 rounded-xl text-xs">
                                <SelectValue placeholder="Select hospital" />
                            </SelectTrigger>
                            <SelectContent>
                                {memberships.map(m => (
                                    <SelectItem key={m.clinicId} value={m.clinicId}>
                                        {m.clinicName}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 md:gap-3 shrink-0">
                <LiveTime timeZone={timeZone} locale={locale} />
                <NotificationDropdown />
                <ModeToggle />
                <div className="w-px h-6 bg-white/10 hidden md:block" />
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
