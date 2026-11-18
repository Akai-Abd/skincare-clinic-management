"use client"

import { useMemo, useState } from "react"
import { Area, AreaChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts"
import { format, parseISO, eachMonthOfInterval, startOfYear, endOfYear, getYear, getMonth } from "date-fns"

interface PatientData {
    created_at: string
}

interface PatientGrowthChartProps {
    patients: PatientData[]
}

type View = "new" | "cumulative"

export function PatientGrowthChart({ patients }: PatientGrowthChartProps) {
    const [view, setView] = useState<View>("new")

    const chartData = useMemo(() => {
        const year = new Date().getFullYear()
        const months = eachMonthOfInterval({ start: startOfYear(new Date(year, 0, 1)), end: endOfYear(new Date(year, 0, 1)) })
        const beforeYear = patients.filter(p => getYear(parseISO(p.created_at)) < year).length
        let runningTotal = beforeYear
        const data = []
        for (const md of months) {
            const m = getMonth(md)
            const newCount = patients.filter(p => {
                const d = parseISO(p.created_at)
                return getMonth(d) === m && getYear(d) === year
            }).length
            runningTotal += newCount
            data.push({ name: format(md, "MMM"), new: newCount, total: runningTotal })
        }
        return data
    }, [patients])

    const currentMonthIdx = new Date().getMonth()
    const currentDot = chartData[currentMonthIdx]

    return (
        <div
            className="rounded-2xl overflow-hidden animate-float-up"
            style={{ animationDelay: '50ms', animationFillMode: 'both', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', backdropFilter: 'blur(16px)', boxShadow: 'var(--card-shadow)' }}
        >
            <div className="p-4">
                <div className="flex items-center justify-between mb-3">
                    <div>
                        <h3 className="text-sm font-bold bg-gradient-to-r from-emerald-400 to-teal-400 bg-clip-text text-transparent">Patient Growth</h3>
                        <p className="text-xs text-muted-foreground mt-0.5">Registrations this year</p>
                    </div>
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/5 border border-white/8">
                        {(['new', 'cumulative'] as View[]).map(v => (
                            <button
                                key={v}
                                onClick={() => setView(v)}
                                className={`px-2.5 py-1 rounded-md text-[10px] font-medium capitalize transition-all duration-200 ${view === v ? 'bg-white/12 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                            >
                                {v}
                            </button>
                        ))}
                    </div>
                </div>
                <ResponsiveContainer width="100%" height={160}>
                    <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                        <defs>
                            <linearGradient id="pgGradNew" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="pgGradTotal" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
                                <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="currentColor" className="text-white/5" />
                        <XAxis dataKey="name" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }} tickLine={false} axisLine={false} />
                        <YAxis tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }} tickLine={false} axisLine={false} allowDecimals={false} />
                        <Tooltip contentStyle={{ background: 'var(--popover)', border: '1px solid var(--glass-border)', borderRadius: '12px', fontSize: '12px', backdropFilter: 'blur(16px)' }} />
                        {view === "new" ? (
                            <Area type="monotone" dataKey="new" stroke="#10b981" strokeWidth={2} fill="url(#pgGradNew)" name="New Patients"
                                isAnimationActive animationDuration={800}
                                dot={(props) => {
                                    if (props.index === currentMonthIdx && currentDot?.new != null)
                                        return <circle key="dot" cx={props.cx} cy={props.cy} r={5} fill="#10b981" stroke="#fff" strokeWidth={2} style={{ filter: 'drop-shadow(0 0 6px #10b981)' }} />
                                    return <g key="empty" />
                                }}
                            />
                        ) : (
                            <>
                                <Area type="monotone" dataKey="total" stroke="#8b5cf6" strokeWidth={2} fill="url(#pgGradTotal)" name="Cumulative"
                                    isAnimationActive animationDuration={800} dot={false}
                                />
                                <Line type="monotone" dataKey="new" stroke="#10b981" strokeWidth={1.5} strokeDasharray="4 3" dot={false} name="New" isAnimationActive animationDuration={800} />
                            </>
                        )}
                        <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '8px' }} />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </div>
    )
}
