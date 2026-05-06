"use client"

import { useMemo } from "react"
import { BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip, Cell } from "recharts"

interface TreatmentData {
    treatment_name?: string | null
}

interface TopTreatmentsChartProps {
    treatments: TreatmentData[]
}

const BAR_COLORS = [
    { stroke: '#2dd4bf', start: '#2dd4bf', end: '#06b6d4' },
    { stroke: '#6366f1', start: '#6366f1', end: '#8b5cf6' },
    { stroke: '#f59e0b', start: '#f59e0b', end: '#f97316' },
    { stroke: '#ec4899', start: '#ec4899', end: '#f43f5e' },
    { stroke: '#8b5cf6', start: '#8b5cf6', end: '#a855f7' },
]

const MEDALS = ['🥇', '🥈', '🥉', '4', '5']

export function TopTreatmentsChart({ treatments }: TopTreatmentsChartProps) {
    const chartData = useMemo(() => {
        const counts: Record<string, number> = {}
        treatments.forEach(t => {
            const name = t.treatment_name || "Unknown"
            counts[name] = (counts[name] || 0) + 1
        })
        const total = treatments.length || 1
        return Object.entries(counts)
            .map(([name, count]) => ({
                name: name.length > 18 ? name.substring(0, 16) + '…' : name,
                fullName: name,
                count,
                pct: Math.round((count / total) * 100),
            }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 5)
    }, [treatments])

    return (
        <div
            className="rounded-2xl overflow-hidden animate-float-up"
            style={{ animationDelay: '150ms', animationFillMode: 'both', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', backdropFilter: 'blur(16px)', boxShadow: 'var(--card-shadow)' }}
        >
            <div className="p-4">
                <div className="mb-3">
                    <h3 className="text-sm font-bold bg-gradient-to-r from-orange-400 to-red-400 bg-clip-text text-transparent">Top Treatments</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">Most performed procedures</p>
                </div>

                {chartData.length === 0 ? (
                    <div className="flex items-center justify-center h-40">
                        <p className="text-sm text-muted-foreground">No data yet.</p>
                    </div>
                ) : (
                    <div className="space-y-2.5">
                        {chartData.map((item, i) => (
                            <div key={item.name} className="group flex items-center gap-3">
                                {/* Rank */}
                                <span className="text-sm w-5 text-center shrink-0">
                                    {i < 3 ? MEDALS[i] : <span className="text-[10px] text-muted-foreground font-semibold">{MEDALS[i]}</span>}
                                </span>
                                {/* Name */}
                                <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors truncate flex-1 min-w-0" title={item.fullName}>
                                    {item.name}
                                </span>
                                {/* Bar */}
                                <div className="w-24 h-2 rounded-full bg-white/8 overflow-hidden shrink-0">
                                    <div
                                        className="h-full rounded-full transition-all duration-700"
                                        style={{
                                            width: `${item.pct}%`,
                                            background: `linear-gradient(90deg, ${BAR_COLORS[i % BAR_COLORS.length].start}, ${BAR_COLORS[i % BAR_COLORS.length].end})`,
                                            boxShadow: `0 0 8px ${BAR_COLORS[i % BAR_COLORS.length].stroke}66`,
                                        }}
                                    />
                                </div>
                                {/* Count + % */}
                                <div className="text-right shrink-0 w-14">
                                    <span className="text-xs font-bold" style={{ color: BAR_COLORS[i % BAR_COLORS.length].stroke }}>{item.count}</span>
                                    <span className="text-[10px] text-muted-foreground ml-1">({item.pct}%)</span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}
