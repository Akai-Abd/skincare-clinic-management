"use client"

import { useState, useMemo } from "react"
import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ArrowLeft } from "lucide-react"
import { format, parseISO, startOfYear, endOfYear, eachMonthOfInterval, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, getYear, getMonth } from "date-fns"

interface TreatmentData {
    treatment_date: string
    cost?: number
    treatment_name?: string
}

interface TreatmentStatisticsProps {
    treatments: TreatmentData[]
}

type ViewMode = 'year' | 'month'

interface ChartDataPoint {
    name: string
    fullName: string
    date: Date
    count: number
    revenue: number
}

interface CustomTooltipProps {
    active?: boolean
    payload?: { payload: ChartDataPoint }[]
    viewMode: ViewMode
}

const CustomTooltip = ({ active, payload, viewMode }: CustomTooltipProps) => {
    if (active && payload && payload.length) {
        const data = payload[0].payload
        return (
            <div className="bg-popover/95 border border-border p-3 rounded-lg shadow-lg backdrop-blur-sm">
                <p className="font-medium text-foreground mb-1">{data.fullName}</p>
                <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                    <div className="flex justify-between gap-4">
                        <span>Treatments:</span>
                        <span className="font-mono font-medium text-foreground">{data.count}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                        <span>Revenue:</span>
                        <span className="font-mono font-medium text-foreground">
                            {new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(data.revenue)}
                        </span>
                    </div>
                </div>
                {viewMode === 'year' && (
                    <p className="text-[10px] text-teal-500 mt-2 font-medium">Click to see daily stats</p>
                )}
            </div>
        )
    }
    return null
}

export function TreatmentStatistics({ treatments }: TreatmentStatisticsProps) {
    const [viewMode, setViewMode] = useState<ViewMode>('year')
    const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
    const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth()) // 0-11

    // Extract available years from data
    const availableYears = useMemo(() => {
        const years = new Set(treatments.map(t => getYear(parseISO(t.treatment_date))))
        const currentYear = new Date().getFullYear()
        years.add(currentYear)
        return Array.from(years).sort((a, b) => b - a)
    }, [treatments])

    // Aggregate data based on view mode
    const chartData = useMemo(() => {
        if (viewMode === 'year') {
            const start = startOfYear(new Date(selectedYear, 0, 1))
            const end = endOfYear(new Date(selectedYear, 0, 1))
            const months = eachMonthOfInterval({ start, end })

            return months.map(monthDate => {
                const monthTreatments = treatments.filter(t =>
                    getYear(parseISO(t.treatment_date)) === selectedYear &&
                    getMonth(parseISO(t.treatment_date)) === getMonth(monthDate)
                )

                return {
                    name: format(monthDate, 'MMM'),
                    fullName: format(monthDate, 'MMMM'),
                    date: monthDate,
                    count: monthTreatments.length,
                    revenue: monthTreatments.reduce((sum, t) => sum + (t.cost || 0), 0)
                }
            })
        } else {
            // Month view - show days
            const start = startOfMonth(new Date(selectedYear, selectedMonth, 1))
            const end = endOfMonth(new Date(selectedYear, selectedMonth, 1))
            const days = eachDayOfInterval({ start, end })

            return days.map(dayDate => {
                const dayTreatments = treatments.filter(t =>
                    isSameDay(parseISO(t.treatment_date), dayDate)
                )

                return {
                    name: format(dayDate, 'd EEE'),
                    fullName: format(dayDate, 'EEEE, do MMMM yyyy'),
                    date: dayDate,
                    count: dayTreatments.length,
                    revenue: dayTreatments.reduce((sum, t) => sum + (t.cost || 0), 0)
                }
            })
        }
    }, [treatments, viewMode, selectedYear, selectedMonth])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleBarClick = (data: any) => {
        // If we are in month view, do nothing on click for now
        if (viewMode === 'month') return;

        // In year view, clicking a month drills down
        if (data && data.date) {
            setSelectedMonth(getMonth(data.date))
            setViewMode('month')
        }
    }

    const handleBackClick = () => {
        setViewMode('year')
    }



    return (
        <Card className="col-span-4 border-t-4 border-teal-500 bg-gradient-to-br from-background to-muted/20">
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle className="bg-gradient-to-r from-teal-400 to-blue-500 bg-clip-text text-transparent w-fit">
                            Treatment Statistics
                        </CardTitle>
                        <CardDescription>
                            {viewMode === 'year'
                                ? `Overview for ${selectedYear}`
                                : `Daily breakdown for ${format(new Date(selectedYear, selectedMonth), 'MMMM yyyy')}`
                            }
                        </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                        {viewMode === 'month' && (
                            <Button variant="outline" size="sm" onClick={handleBackClick} className="h-8">
                                <ArrowLeft className="w-4 h-4 mr-1" />
                                Back
                            </Button>
                        )}
                        <Select
                            value={String(selectedYear)}
                            onValueChange={(val) => {
                                setSelectedYear(parseInt(val))
                                setViewMode('year')
                            }}
                        >
                            <SelectTrigger className="w-[100px] h-8">
                                <SelectValue placeholder="Year" />
                            </SelectTrigger>
                            <SelectContent>
                                {availableYears.map(year => (
                                    <SelectItem key={year} value={String(year)}>
                                        {year}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="pl-0">
                <ResponsiveContainer width="100%" height={350}>
                    <BarChart key={`${viewMode}-${selectedYear}-${selectedMonth}`} data={chartData} margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
                        <defs>
                            <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#2dd4bf" stopOpacity={0.8} />
                                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.8} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--muted-foreground))" opacity={0.1} />
                        <XAxis
                            dataKey="name"
                            stroke="hsl(var(--muted-foreground))"
                            fontSize={12}
                            tickLine={false}
                            axisLine={false}
                            dy={10}
                        />
                        <YAxis
                            stroke="hsl(var(--muted-foreground))"
                            fontSize={12}
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(value) => `${value}`}
                            allowDecimals={false}
                        />
                        <Tooltip
                            content={<CustomTooltip viewMode={viewMode} />}
                            cursor={{ fill: '#7c3aed', opacity: 0.2 }}
                        />
                        <Bar
                            dataKey="count"
                            fill="url(#barGradient)"
                            radius={[4, 4, 0, 0]}
                            style={{ cursor: viewMode === 'year' ? 'pointer' : 'default' }}
                            onClick={handleBarClick}
                        />
                    </BarChart>
                </ResponsiveContainer>
            </CardContent>
        </Card>
    )
}
