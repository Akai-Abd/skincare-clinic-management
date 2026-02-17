"use client"

import { useState } from "react"
import Link from "next/link"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Search } from "lucide-react"
import { format } from "date-fns"
import { TreatmentWithPatient } from "@/types"

interface TreatmentsTableProps {
    treatments: TreatmentWithPatient[]
}

export function TreatmentsTable({ treatments: initialTreatments }: TreatmentsTableProps) {
    const [searchQuery, setSearchQuery] = useState("")

    const filteredTreatments = initialTreatments.filter(t =>
        t.treatment_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.patients?.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.patients?.patient_code?.toLowerCase().includes(searchQuery.toLowerCase())
    )

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-2">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        type="search"
                        placeholder="Search treatments..."
                        className="pl-9"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
            </div>

            <div className="border rounded-lg">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Date</TableHead>
                            <TableHead>Patient</TableHead>
                            <TableHead>Treatment</TableHead>
                            <TableHead>Concern</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {filteredTreatments.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={6} className="h-24 text-center">
                                    No treatments found.
                                </TableCell>
                            </TableRow>
                        ) : (
                            filteredTreatments.map((treatment) => (
                                <TableRow key={treatment.id}>
                                    <TableCell>
                                        {format(new Date(treatment.treatment_date), "dd MMM yyyy")}
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex flex-col">
                                            <span className="font-medium">{treatment.patients?.full_name}</span>
                                            <span className="text-xs text-muted-foreground">{treatment.patients?.patient_code}</span>
                                        </div>
                                    </TableCell>
                                    <TableCell>{treatment.treatment_name}</TableCell>
                                    <TableCell>{treatment.skin_concern || "--"}</TableCell>
                                    <TableCell>
                                        <Badge variant={treatment.status === 'Completed' ? 'default' : 'outline'}>
                                            {treatment.status}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={`/treatments/${treatment.id}`}>View</Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>
        </div>
    )
}
