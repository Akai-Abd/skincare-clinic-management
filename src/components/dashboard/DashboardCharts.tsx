'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"



import { TreatmentStatistics } from "./TreatmentStatistics"
import { Treatment, Patient } from "@/types"

interface DashboardChartsProps {
    recentTreatments: (Treatment & { patient: Patient })[]
    allTreatments: Treatment[] // Added for the new chart
}

export function DashboardCharts({ recentTreatments, allTreatments }: DashboardChartsProps) {
    return (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
            <TreatmentStatistics treatments={allTreatments} />
            <Card className="col-span-3 border-t-4 border-indigo-500 bg-gradient-to-br from-background to-muted/20">
                <CardHeader>
                    <CardTitle className="bg-gradient-to-r from-indigo-400 to-violet-500 bg-clip-text text-transparent w-fit">Recent Treatments</CardTitle>
                    <CardDescription>
                        Latest treatments performed.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="space-y-8">
                        {recentTreatments.map((treatment, i) => (
                            <div key={i} className="flex items-center group cursor-pointer hover:bg-white/5 p-2 rounded-lg transition-colors">
                                <Avatar className="h-9 w-9 border border-white/10">
                                    <AvatarImage src={treatment.patient?.profile_photo_url} />
                                    <AvatarFallback className="bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold">
                                        {treatment.patient?.full_name?.substring(0, 2).toUpperCase() || "PT"}
                                    </AvatarFallback>
                                </Avatar>
                                <div className="ml-4 space-y-1">
                                    <p className="text-sm font-medium leading-none group-hover:text-indigo-400 transition-colors">{treatment.patient?.full_name || "Unknown Patient"}</p>
                                    <p className="text-sm text-muted-foreground">
                                        {treatment.treatment_name}
                                    </p>
                                </div>
                                <div className="ml-auto font-medium text-indigo-400">+₹{treatment.cost || 0}</div>
                            </div>
                        ))}
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}
