"use client"

import { useMemo, useState } from "react"
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Sector } from "recharts"

interface TreatmentData {
    skin_concern?: string | null
    treatment_type?: string | null
}

interface TreatmentBreakdownChartProps {
    treatments: TreatmentData[]
}

const COLORS = ["#2dd4bf", "#6366f1", "#f59e0b", "#ec4899", "#8b5cf6", "#14b8a6", "#f97316"]

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const renderActiveShape = (props: any) => {
    const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill } = props
    return (
        <g>
            <Sector cx={cx} cy={cy} innerRadius={innerRadius} outerRadius={outerRadius + 8} startAngle={startAngle} endAngle={endAngle} fill={fill} style={{ filter: `drop-shadow(0 0 8px ${fill}88)` }} />
        </g>
    )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const CustomPieTooltip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null
    const item = payload[0]
    const color: string = item.payload?.fill || COLORS[0]
    const name: string = item.name
    const value: number = item.value
    const total: number = payload[0]?.payload?.__total ?? item.value
    const pct = total > 0 ? Math.round((value / total) * 100) : 0

    return (
        <div style={{
            background: 'rgba(15, 20, 40, 0.95)',
            border: `1px solid ${color}55`,
            borderRadius: '12px',
            padding: '10px 14px',
            backdropFilter: 'blur(20px)',
            boxShadow: `0 8px 32px rgba(0,0,0,0.5), 0 0 12px ${color}33`,
            minWidth: 160,
            pointerEvents: 'none',
        }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: color, flexShrink: 0, boxShadow: `0 0 6px ${color}` }} />
                <span style={{ color: '#e2e8f0', fontSize: 12, fontWeight: 600, lineHeight: 1 }}>{name}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                <span style={{ color, fontSize: 22, fontWeight: 800, lineHeight: 1 }}>{pct}%</span>
                <span style={{ color: '#94a3b8', fontSize: 11 }}>{value} treatment{value !== 1 ? 's' : ''}</span>
            </div>
        </div>
    )
}

export function TreatmentBreakdownChart({ treatments }: TreatmentBreakdownChartProps) {
    const [activeIndex, setActiveIndex] = useState<number | undefined>(undefined)

    const chartData = useMemo(() => {
        const counts: Record<string, number> = {}
        treatments.forEach(t => {
            const cat = t.treatment_type || t.skin_concern || "Other"
            counts[cat] = (counts[cat] || 0) + 1
        })
        return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 7)
    }, [treatments])

    const total = chartData.reduce((s, d) => s + d.value, 0)
    // Inject total into each entry so the custom tooltip can compute % without closure
    const chartDataWithTotal = chartData.map(d => ({ ...d, __total: total }))

    return (
        <div
            className="col-span-3 rounded-2xl overflow-hidden animate-float-up"
            style={{ animationDelay: '100ms', animationFillMode: 'both', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', backdropFilter: 'blur(16px)', boxShadow: 'var(--card-shadow)' }}
        >
            <div className="p-5 h-full flex flex-col">
                <div className="mb-4">
                    <h3 className="text-base font-bold bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent">Treatment Mix</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">Distribution by type</p>
                </div>

                {chartData.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center">
                        <p className="text-sm text-muted-foreground">No treatment data yet.</p>
                    </div>
                ) : (
                    <div className="flex flex-col gap-4 flex-1">
                        {/* Donut */}
                        <div className="relative flex-1 min-h-[180px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={chartDataWithTotal}
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={55}
                                        outerRadius={85}
                                        paddingAngle={3}
                                        dataKey="value"
                                        stroke="none"
                                        activeIndex={activeIndex}
                                        activeShape={renderActiveShape}
                                        onMouseEnter={(_, index) => setActiveIndex(index)}
                                        onMouseLeave={() => setActiveIndex(undefined)}
                                        isAnimationActive
                                        animationDuration={800}
                                    >
                                        {chartDataWithTotal.map((_, index) => (
                                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                        ))}
                                    </Pie>
                                    <Tooltip
                                        content={<CustomPieTooltip />}
                                        cursor={false}
                                    />
                                </PieChart>
                            </ResponsiveContainer>
                            {/* Center stat */}
                            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center pointer-events-none">
                                <p className="text-2xl font-extrabold text-foreground leading-none">{total}</p>
                                <p className="text-[10px] text-muted-foreground mt-1">Total</p>
                            </div>
                        </div>

                        {/* Vertical legend with % bars */}
                        <div className="space-y-2">
                            {chartData.slice(0, 5).map((item, i) => (
                                <div key={item.name} className="flex items-center gap-2 group">
                                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
                                    <span className="text-xs text-muted-foreground truncate flex-1 min-w-0">{item.name}</span>
                                    <div className="w-16 h-1.5 rounded-full bg-white/8 overflow-hidden shrink-0">
                                        <div
                                            className="h-full rounded-full transition-all duration-700"
                                            style={{ width: `${(item.value / total) * 100}%`, background: COLORS[i % COLORS.length] }}
                                        />
                                    </div>
                                    <span className="text-xs font-medium w-7 text-right" style={{ color: COLORS[i % COLORS.length] }}>
                                        {Math.round((item.value / total) * 100)}%
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    )
}
