"use client"

import { useState, useMemo } from "react"
import {
    Area,
    AreaChart,
    Bar,
    ComposedChart,
    ResponsiveContainer,
    XAxis,
    YAxis,
    Tooltip,
    CartesianGrid,
    ReferenceLine,
} from "recharts"
import { format, parseISO, subWeeks, startOfWeek, endOfWeek, eachMonthOfInterval, startOfYear, endOfYear, getYear, getMonth } from "date-fns"

interface InvoiceData {
    total: number
    invoice_date: string
}

interface TreatmentData {
    treatment_date: string
    cost?: number
}

interface RevenueAreaChartProps {
    invoices: InvoiceData[]
    treatments: TreatmentData[]
}

type Period = "weekly" | "monthly" | "yearly"

const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: { value: number; name: string }[]; label?: string }) => {
    if (!active || !payload?.length) return null
    const revenue = payload.find(p => p.name === 'revenue')?.value ?? 0
    const txCount = payload.find(p => p.name === 'treatments')?.value ?? 0
    const formatINR = (v: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 }).format(v)

    return (
        <div className="rounded-xl border border-white/10 bg-popover/95 backdrop-blur-xl p-3 shadow-2xl text-xs min-w-[140px]">
            <p className="font-semibold text-foreground mb-2">{label}</p>
            <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-teal-400 shrink-0" />
                        <span className="text-muted-foreground">Revenue</span>
                    </div>
                    <span className="font-bold text-teal-400">{formatINR(revenue)}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-indigo-400 shrink-0" />
                        <span className="text-muted-foreground">Treatments</span>
                    </div>
                    <span className="font-bold text-indigo-400">{txCount}</span>
                </div>
            </div>
        </div>
    )
}

export function RevenueAreaChart({ invoices, treatments }: RevenueAreaChartProps) {
    const [period, setPeriod] = useState<Period>("monthly")

    const chartData = useMemo(() => {
        const now = new Date()

        if (period === "weekly") {
            return Array.from({ length: 12 }, (_, i) => {
                const weekStart = startOfWeek(subWeeks(now, 11 - i), { weekStartsOn: 1 })
                const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 })
                const weekInvoices = invoices.filter(inv => inv.invoice_date && parseISO(inv.invoice_date) >= weekStart && parseISO(inv.invoice_date) <= weekEnd)
                const weekTx = treatments.filter(t => t.treatment_date && parseISO(t.treatment_date) >= weekStart && parseISO(t.treatment_date) <= weekEnd)
                return { name: format(weekStart, "dd MMM"), revenue: weekInvoices.reduce((s, inv) => s + (inv.total || 0), 0), treatments: weekTx.length }
            })
        }

        if (period === "monthly") {
            const year = now.getFullYear()
            const months = eachMonthOfInterval({ start: startOfYear(new Date(year, 0, 1)), end: endOfYear(new Date(year, 0, 1)) })
            return months.map(md => {
                const m = getMonth(md); const y = getYear(md)
                const mInv = invoices.filter(inv => inv.invoice_date && getMonth(parseISO(inv.invoice_date)) === m && getYear(parseISO(inv.invoice_date)) === y)
                const mTx = treatments.filter(t => t.treatment_date && getMonth(parseISO(t.treatment_date)) === m && getYear(parseISO(t.treatment_date)) === y)
                return { name: format(md, "MMM"), revenue: mInv.reduce((s, inv) => s + (inv.total || 0), 0), treatments: mTx.length }
            })
        }

        return Array.from({ length: 5 }, (_, i) => {
            const year = now.getFullYear() - 4 + i
            const yInv = invoices.filter(inv => inv.invoice_date && getYear(parseISO(inv.invoice_date)) === year)
            const yTx = treatments.filter(t => t.treatment_date && getYear(parseISO(t.treatment_date)) === year)
            return { name: String(year), revenue: yInv.reduce((s, inv) => s + (inv.total || 0), 0), treatments: yTx.length }
        })
    }, [invoices, treatments, period])

    const avgRevenue = chartData.length ? chartData.reduce((s, d) => s + d.revenue, 0) / chartData.length : 0
    const formatINR = (v: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 }).format(v)

    return (
        <div
            className="col-span-4 rounded-2xl overflow-hidden animate-float-up"
            style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', backdropFilter: 'blur(16px)', boxShadow: 'var(--card-shadow)' }}
        >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-teal-500 to-blue-500 opacity-80 relative" />
            <div className="p-5">
                <div className="flex items-center justify-between mb-5">
                    <div>
                        <h3 className="text-base font-bold bg-gradient-to-r from-teal-400 to-blue-400 bg-clip-text text-transparent">Revenue Trend</h3>
                        <p className="text-xs text-muted-foreground mt-0.5">Revenue & treatment volume</p>
                    </div>
                    {/* Segmented control */}
                    <div className="relative flex items-center gap-1 p-1 rounded-xl bg-white/5 border border-white/8">
                        {(["weekly", "monthly", "yearly"] as Period[]).map((p) => (
                            <button
                                key={p}
                                onClick={() => setPeriod(p)}
                                className={`relative px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 capitalize ${period === p ? 'bg-white/12 text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                            >
                                {p}
                            </button>
                        ))}
                    </div>
                </div>
                <div style={{ minHeight: 280 }}>
                <ResponsiveContainer width="100%" height={280}>
                    <ComposedChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                        <defs>
                            <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#2dd4bf" stopOpacity={0.4} />
                                <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="currentColor" className="text-white/5" />
                        <XAxis dataKey="name" stroke="transparent" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} tickLine={false} />
                        <YAxis yAxisId="left" stroke="transparent" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} tickLine={false} tickFormatter={formatINR} width={60} />
                        <YAxis yAxisId="right" orientation="right" stroke="transparent" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} tickLine={false} allowDecimals={false} width={30} />
                        {avgRevenue > 0 && (
                            <ReferenceLine yAxisId="left" y={avgRevenue} stroke="#6366f1" strokeDasharray="4 4" strokeOpacity={0.5}
                                label={{ value: 'avg', fill: '#6366f1', fontSize: 10, position: 'insideTopRight' }}
                            />
                        )}
                        <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.08)', strokeWidth: 1 }} />
                        <Area yAxisId="left" type="monotone" dataKey="revenue" stroke="#2dd4bf" strokeWidth={2.5} fill="url(#revGrad)" isAnimationActive animationDuration={800} dot={false} activeDot={{ r: 5, fill: '#2dd4bf', stroke: '#fff', strokeWidth: 2 }} />
                        <Bar yAxisId="right" dataKey="treatments" fill="#6366f1" radius={[4, 4, 0, 0]} opacity={0.6} barSize={12} isAnimationActive animationDuration={800} />
                    </ComposedChart>
                </ResponsiveContainer>
                </div>
            </div>
        </div>
    )
}
