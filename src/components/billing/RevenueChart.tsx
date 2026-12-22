"use client"

import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

interface RevenueData {
    date: string
    total: number
}

interface Props {
    data: RevenueData[]
}

export function RevenueChart({ data }: Props) {
    return (
        <Card>
            <CardHeader>
                <CardTitle>Daily Revenue</CardTitle>
            </CardHeader>
            <CardContent className="pl-2">
                <div className="h-[200px]">
                    <ResponsiveContainer width="100%" height={200}>
                        <BarChart data={data}>
                            <XAxis
                                dataKey="date"
                                stroke="#888888"
                                fontSize={12}
                                tickLine={false}
                                axisLine={false}
                            />
                            <YAxis
                                stroke="#888888"
                                fontSize={12}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(value) => `₹${value}`}
                            />
                            <Tooltip
                                cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                                contentStyle={{
                                    backgroundColor: 'var(--popover)',
                                    color: 'var(--popover-foreground)',
                                    border: '1px solid var(--border)',
                                    borderRadius: '8px',
                                    boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
                                }}
                                labelStyle={{ color: 'var(--popover-foreground)', fontWeight: 600 }}
                                itemStyle={{ color: '#2dd4bf' }}
                            />
                            <Bar
                                dataKey="total"
                                fill="#2dd4bf" // Teal-400
                                radius={[4, 4, 0, 0]}
                            />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </CardContent>
        </Card>
    )
}
