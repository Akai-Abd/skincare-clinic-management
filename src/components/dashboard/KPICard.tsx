"use client"

import { useEffect, useRef, useState } from "react"
import { TrendingUp, TrendingDown, Users, Calendar, Syringe, DollarSign, IndianRupee } from "lucide-react"
import type { LucideIcon } from "lucide-react"

const iconMap: Record<string, LucideIcon> = {
    Users,
    Calendar,
    Syringe,
    DollarSign,
    IndianRupee,
}

interface KPICardProps {
    title: string
    value: string | number
    subtitle: string
    icon: string
    trend?: number
    sparklineData?: number[]
    gradientFrom: string
    gradientTo: string
    borderColor: string
    glowColor: string
    href?: string
}

function useCountUp(target: number, duration = 800) {
    const [count, setCount] = useState(0)
    const raf = useRef<number | null>(null)
    const start = useRef<number | null>(null)

    useEffect(() => {
        if (target === 0) {
            start.current = null
            raf.current = requestAnimationFrame(() => setCount(0))
            return () => { if (raf.current) cancelAnimationFrame(raf.current) }
        }
        start.current = null
        const step = (timestamp: number) => {
            if (!start.current) start.current = timestamp
            const progress = Math.min((timestamp - start.current) / duration, 1)
            const eased = 1 - Math.pow(1 - progress, 3) // ease-out cubic
            setCount(Math.round(eased * target))
            if (progress < 1) raf.current = requestAnimationFrame(step)
        }
        raf.current = requestAnimationFrame(step)
        return () => { if (raf.current) cancelAnimationFrame(raf.current) }
    }, [target, duration])

    return count
}

function Sparkline({ data, strokeColor, id }: { data: number[]; strokeColor: string; id: string }) {
    if (!data || data.length < 2) return null
    const min = Math.min(...data)
    const max = Math.max(...data)
    const range = max - min || 1
    const width = 140
    const height = 40
    const points = data.map((val, i) => {
        const x = (i / (data.length - 1)) * width
        const y = height - ((val - min) / range) * (height - 8) - 4
        return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    const polylinePoints = points.join(' ')
    const fillPath = `M 0,${height} L ${points.join(' L ')} L ${width},${height} Z`

    return (
        <div className="w-full h-11 -mx-1 relative z-10">
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible" preserveAspectRatio="none">
                <defs>
                    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={strokeColor} stopOpacity="0.3" />
                        <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
                    </linearGradient>
                </defs>
                <path d={fillPath} fill={`url(#${id})`} />
                <polyline fill="none" stroke={strokeColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={polylinePoints} />
            </svg>
        </div>
    )
}

export function KPICard({
    title,
    value,
    subtitle,
    icon: iconName,
    trend,
    sparklineData = [],
    gradientFrom,
    gradientTo,
    glowColor,
}: KPICardProps) {
    const Icon = iconMap[iconName] || Users
    const isNumeric = typeof value === 'number'
    const animatedValue = useCountUp(isNumeric ? (value as number) : 0)
    const displayValue = isNumeric ? animatedValue.toLocaleString('en-IN') : value
    const isPositive = trend !== undefined && trend >= 0
    const strokeColor = isPositive ? '#10b981' : '#f43f5e'
    const gradientId = `spark-${title.replace(/\s/g, '')}`

    const glowRgba = glowColor.replace('0 0 28px ', '')

    return (
        <div
            className="group relative overflow-hidden rounded-2xl p-5 transition-all duration-300 hover:-translate-y-1.5 cursor-pointer animate-float-up"
            style={{
                background: 'var(--glass-bg)',
                border: `1px solid ${glowRgba.replace('0.4)', '0.25)')}`,
                backdropFilter: 'blur(16px)',
                boxShadow: `var(--card-shadow), inset 0 0 0 1px ${glowRgba.replace('0.4)', '0.08)')}`,
            }}
            onMouseEnter={e => {
                (e.currentTarget as HTMLDivElement).style.boxShadow = `${glowColor}, inset 0 0 0 1px ${glowRgba.replace('0.4)', '0.18)')}`
            }}
            onMouseLeave={e => {
                (e.currentTarget as HTMLDivElement).style.boxShadow = `var(--card-shadow), inset 0 0 0 1px ${glowRgba.replace('0.4)', '0.08)')}`
            }}
        >
            {/* Coloured top accent bar */}
            <div className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${gradientFrom} ${gradientTo} opacity-80`} />

            {/* Soft ambient background glow */}
            <div className={`absolute -top-8 -right-8 w-32 h-32 rounded-full bg-gradient-to-br ${gradientFrom} ${gradientTo} opacity-5 group-hover:opacity-10 transition-opacity duration-300 blur-2xl`} />

            {/* Header row */}
            <div className="flex items-start justify-between mb-4 relative z-10">
                <p className="text-sm font-medium text-muted-foreground">{title}</p>
                <div
                    className={`flex items-center justify-center w-9 h-9 rounded-xl bg-gradient-to-br ${gradientFrom} ${gradientTo} opacity-80 group-hover:opacity-100 group-hover:scale-110 transition-all duration-300`}
                    style={{ boxShadow: glowColor }}
                >
                    <Icon className="w-4 h-4 text-white" />
                </div>
            </div>

            {/* Value */}
            <div className="relative z-10 mb-1">
                <div className={`text-3xl font-extrabold tracking-tight bg-gradient-to-r ${gradientFrom} ${gradientTo} bg-clip-text text-transparent`}>
                    {displayValue}
                </div>
            </div>

            {/* Subtitle + trend */}
            <div className="flex items-center gap-2 mb-3 relative z-10">
                <p className="text-xs text-muted-foreground">{subtitle}</p>
                {trend !== undefined && (
                    <span className={`flex items-center gap-0.5 text-xs font-semibold px-2 py-0.5 rounded-full ${isPositive ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'}`}>
                        {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {isPositive ? '+' : ''}{trend}%
                    </span>
                )}
            </div>

            {/* Sparkline (Inline SVG, 0 bundle weight) */}
            <Sparkline data={sparklineData} strokeColor={strokeColor} id={gradientId} />
        </div>
    )
}
