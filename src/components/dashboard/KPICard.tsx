"use client"

import { useEffect, useRef, useState } from "react"
import { TrendingUp, TrendingDown, Users, Calendar, Syringe, DollarSign } from "lucide-react"
import { Area, AreaChart, ResponsiveContainer } from "recharts"
import type { LucideIcon } from "lucide-react"

const iconMap: Record<string, LucideIcon> = {
    Users,
    Calendar,
    Syringe,
    DollarSign,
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

function useCountUp(target: number, duration = 1000) {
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

export function KPICard({
    title,
    value,
    subtitle,
    icon: iconName,
    trend,
    sparklineData = [],
    gradientFrom,
    gradientTo,
    borderColor,
    glowColor,
}: KPICardProps) {
    const Icon = iconMap[iconName] || Users
    const isNumeric = typeof value === 'number'
    const animatedValue = useCountUp(isNumeric ? (value as number) : 0)
    const displayValue = isNumeric ? animatedValue.toLocaleString('en-IN') : value
    const chartData = sparklineData.map((v, i) => ({ value: v, index: i }))
    const isPositive = trend !== undefined && trend >= 0
    const strokeColor = isPositive ? '#10b981' : '#f43f5e'
    const gradientId = `spark-${title.replace(/\s/g, '')}`

    // Extract a CSS color from the glowColor shadow string for use as border
    const glowRgba = glowColor.replace('0 0 28px ', '')

    return (
        <div
            className={`group relative overflow-hidden rounded-2xl p-5 transition-all duration-300 hover:-translate-y-1.5 cursor-pointer animate-float-up`}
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
            <div className="flex items-center gap-2 mb-4 relative z-10">
                <p className="text-xs text-muted-foreground">{subtitle}</p>
                {trend !== undefined && (
                    <span className={`flex items-center gap-0.5 text-xs font-semibold px-2 py-0.5 rounded-full ${isPositive ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'}`}>
                        {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {isPositive ? '+' : ''}{trend}%
                    </span>
                )}
            </div>

            {/* Sparkline */}
            {chartData.length > 0 && (
                <div className="w-full h-14 -mx-1 relative z-10">
                    <ResponsiveContainer width="100%" height={56}>
                        <AreaChart data={chartData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
                            <defs>
                                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor={strokeColor} stopOpacity={0.3} />
                                    <stop offset="95%" stopColor={strokeColor} stopOpacity={0} />
                                </linearGradient>
                            </defs>
                            <Area
                                type="monotone"
                                dataKey="value"
                                stroke={strokeColor}
                                strokeWidth={2}
                                fill={`url(#${gradientId})`}
                                isAnimationActive={true}
                                animationDuration={1200}
                                dot={false}
                            />
                        </AreaChart>
                    </ResponsiveContainer>
                </div>
            )}
        </div>
    )
}
