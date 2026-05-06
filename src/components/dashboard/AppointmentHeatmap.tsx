"use client"

import { useMemo } from "react"

interface AppointmentData {
    appointment_date: string
    appointment_time?: string
}

interface AppointmentHeatmapProps {
    appointments: AppointmentData[]
}

const HOURS = ["09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20"]
const HOUR_LABELS = ["9AM", "10", "11", "12P", "1P", "2P", "3P", "4P", "5P", "6P", "7P", "8PM"]
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

const HEAT_COLORS = [
    'bg-white/5 border-white/5',
    'bg-teal-900/50 border-teal-800/40',
    'bg-teal-700/60 border-teal-600/50',
    'bg-teal-500/70 border-teal-400/60',
    'bg-teal-400/85 border-teal-300/70',
]

export function AppointmentHeatmap({ appointments }: AppointmentHeatmapProps) {
    const heatmapData = useMemo(() => {
        const grid: number[][] = Array.from({ length: HOURS.length }, () => Array(7).fill(0))
        appointments.forEach(apt => {
            if (!apt.appointment_time || !apt.appointment_date) return
            const hour = apt.appointment_time.substring(0, 2)
            const date = new Date(apt.appointment_date)
            let day = date.getDay() - 1
            if (day < 0) day = 6
            const hourIdx = HOURS.indexOf(hour)
            if (hourIdx >= 0 && day >= 0 && day < 7) grid[hourIdx][day]++
        })
        return grid
    }, [appointments])

    const maxVal = Math.max(1, ...heatmapData.flat())

    const getColorClass = (value: number) => {
        if (value === 0) return HEAT_COLORS[0]
        const intensity = value / maxVal
        if (intensity < 0.2) return HEAT_COLORS[1]
        if (intensity < 0.45) return HEAT_COLORS[2]
        if (intensity < 0.7) return HEAT_COLORS[3]
        return HEAT_COLORS[4]
    }

    return (
        <div
            className="rounded-2xl overflow-hidden animate-float-up"
            style={{ animationDelay: '100ms', animationFillMode: 'both', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', backdropFilter: 'blur(16px)', boxShadow: 'var(--card-shadow)' }}
        >
            <div className="p-4">
                <div className="mb-3">
                    <h3 className="text-sm font-bold bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text text-transparent">Appointment Heatmap</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">Busiest hours &amp; days</p>
                </div>

                <div className="space-y-1">
                    {/* Day headers */}
                    <div className="grid gap-1" style={{ gridTemplateColumns: "28px repeat(7, 1fr)" }}>
                        <div />
                        {DAYS.map(d => (
                            <div key={d} className="text-[9px] text-muted-foreground text-center font-semibold">{d}</div>
                        ))}
                    </div>

                    {/* Grid */}
                    {heatmapData.map((row, hourIdx) => (
                        <div key={hourIdx} className="grid gap-1" style={{ gridTemplateColumns: "28px repeat(7, 1fr)" }}>
                            <div className="text-[9px] text-muted-foreground flex items-center">{HOUR_LABELS[hourIdx]}</div>
                            {row.map((value, dayIdx) => (
                                <div
                                    key={dayIdx}
                                    className={`aspect-square rounded-md border ${getColorClass(value)} hover:scale-110 hover:ring-1 hover:ring-teal-400/60 cursor-default transition-all duration-150`}
                                    title={`${DAYS[dayIdx]} ${HOUR_LABELS[hourIdx]}: ${value} appt${value !== 1 ? 's' : ''}`}
                                    style={{ animationDelay: `${(hourIdx * 7 + dayIdx) * 8}ms`, animationFillMode: 'both' }}
                                />
                            ))}
                        </div>
                    ))}
                </div>

                {/* Legend */}
                <div className="flex items-center gap-2 mt-3 pt-2 border-t border-white/6">
                    <span className="text-[9px] text-muted-foreground">Low</span>
                    <div className="flex gap-1 flex-1">
                        {HEAT_COLORS.map((cls, i) => (
                            <div key={i} className={`flex-1 h-2 rounded-sm ${cls.split(' ')[0]}`} />
                        ))}
                    </div>
                    <span className="text-[9px] text-muted-foreground">High</span>
                </div>
            </div>
        </div>
    )
}
