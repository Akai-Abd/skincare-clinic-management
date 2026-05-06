'use client'

import { useEffect, useState } from 'react'
import { Users, Calendar, IndianRupee, Sparkles } from 'lucide-react'

interface WelcomeBannerProps {
    patientCount: number
    appointmentsToday: number
    revenueThisMonth: number
}

function getGreeting() {
    const h = new Date().getHours()
    if (h < 12) return 'Good Morning'
    if (h < 17) return 'Good Afternoon'
    return 'Good Evening'
}

function AnimatedNumber({ value, prefix = '', suffix = '' }: { value: number; prefix?: string; suffix?: string }) {
    const [display, setDisplay] = useState(0)

    useEffect(() => {
        if (value === 0) return
        const duration = 1200
        const steps = 40
        const step = value / steps
        let current = 0
        let count = 0
        const timer = setInterval(() => {
            count++
            current = Math.min(current + step, value)
            setDisplay(Math.round(current))
            if (count >= steps) clearInterval(timer)
        }, duration / steps)
        return () => clearInterval(timer)
    }, [value])

    return <span>{prefix}{display.toLocaleString('en-IN')}{suffix}</span>
}

export function WelcomeBanner({ patientCount, appointmentsToday, revenueThisMonth }: WelcomeBannerProps) {
    const [greeting, setGreeting] = useState('')
    const [dateStr, setDateStr] = useState('')

    useEffect(() => {
        setGreeting(getGreeting())
        const now = new Date()
        setDateStr(now.toLocaleDateString('en-IN', {
            timeZone: 'Asia/Kolkata',
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        }))
    }, [])

    const stats = [
        { icon: Users, label: 'Total Patients', value: patientCount, prefix: '', suffix: '' },
        { icon: Calendar, label: 'Today\'s Appointments', value: appointmentsToday, prefix: '', suffix: '' },
        { icon: IndianRupee, label: 'Revenue This Month', value: revenueThisMonth, prefix: '₹', suffix: '' },
    ]

    return (
        <div className="relative w-full overflow-hidden rounded-2xl animate-float-up">
            {/* Gradient background */}
            <div className="absolute inset-0 bg-gradient-to-br from-teal-600/80 via-indigo-700/70 to-purple-800/80 animate-gradient" />

            {/* Mesh grid overlay */}
            <div
                className="absolute inset-0 opacity-10"
                style={{
                    backgroundImage: `linear-gradient(rgba(255,255,255,0.15) 1px, transparent 1px),
                                      linear-gradient(90deg, rgba(255,255,255,0.15) 1px, transparent 1px)`,
                    backgroundSize: '40px 40px',
                }}
            />

            {/* Radial light spot */}
            <div className="absolute -top-12 -left-12 w-64 h-64 bg-teal-400/20 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-12 -right-12 w-64 h-64 bg-purple-400/20 rounded-full blur-3xl pointer-events-none" />

            {/* Content */}
            <div className="relative z-10 p-7 md:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 min-h-[140px]">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <Sparkles className="w-5 h-5 text-teal-300" />
                        <p className="text-teal-200 text-sm font-medium">{dateStr}</p>
                    </div>
                    <h2 className="text-2xl md:text-3xl font-bold text-white tracking-tight">
                        {greeting}, Dr. RIYAZ 👋
                    </h2>
                    <p className="text-white/60 text-sm">Here&apos;s your clinic snapshot for today</p>
                </div>

                {/* Stats chips */}
                <div className="flex flex-wrap gap-3">
                    {stats.map((stat) => {
                        const Icon = stat.icon
                        return (
                            <div
                                key={stat.label}
                                className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white/10 border border-white/20 backdrop-blur-sm hover:bg-white/15 transition-colors"
                            >
                                <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-white/15">
                                    <Icon className="w-4 h-4 text-white" />
                                </div>
                                <div>
                                    <p className="text-[10px] text-white/60 leading-none mb-0.5">{stat.label}</p>
                                    <p className="text-sm font-bold text-white leading-none">
                                        <AnimatedNumber value={stat.value} prefix={stat.prefix} suffix={stat.suffix} />
                                    </p>
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>
        </div>
    )
}
