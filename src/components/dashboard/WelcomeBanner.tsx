'use client'

import { useState } from 'react'
import { Sparkles } from 'lucide-react'

interface WelcomeBannerProps {
    doctorName?: string
    patientCount?: number
    appointmentsToday?: number
    revenueThisMonth?: number
}

function getGreeting() {
    const h = new Date().getHours()
    if (h < 12) return 'Good Morning'
    if (h < 17) return 'Good Afternoon'
    return 'Good Evening'
}

export function WelcomeBanner({ doctorName = 'Doctor' }: WelcomeBannerProps) {
    const [greeting] = useState(() => getGreeting())
    const [dateStr] = useState(() => {
        const now = new Date()
        return now.toLocaleDateString('en-IN', {
            timeZone: 'Asia/Kolkata',
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        })
    })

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

            {/* Radial light spots */}
            <div className="absolute -top-12 -left-12 w-64 h-64 bg-teal-400/20 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-12 -right-12 w-64 h-64 bg-purple-400/20 rounded-full blur-3xl pointer-events-none" />

            {/* Content */}
            <div className="relative z-10 px-4 py-4 sm:px-6 sm:py-5 md:px-8 md:py-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 sm:gap-4">
                <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-teal-300 shrink-0" />
                        <p className="text-teal-200 text-xs md:text-sm font-medium">{dateStr}</p>
                    </div>
                    <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-white tracking-tight break-words">
                        {greeting}, {doctorName.startsWith('Dr.') ? doctorName : `Dr. ${doctorName}`} 👋
                    </h2>
                    <p className="text-white/70 text-xs md:text-sm">Here&apos;s your hospital snapshot for today</p>
                </div>
            </div>
        </div>
    )
}
