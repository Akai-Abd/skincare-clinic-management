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
import { Search, Download } from "lucide-react"
import { format } from "date-fns"
import { TreatmentWithPatient } from "@/types"
import { exportToCSV } from "@/lib/export-csv"
import { toast } from "sonner"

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

    function handleExportCSV() {
        if (filteredTreatments.length === 0) {
            toast.error("No treatments to export")
            return
        }
        const rows = filteredTreatments.map(t => ({
            treatment_date: t.treatment_date ? format(new Date(t.treatment_date), "yyyy-MM-dd") : "",
            patient_name: t.patients?.full_name || "",
            patient_code: t.patients?.patient_code || "",
            treatment_name: t.treatment_name,
            session: t.total_sessions && t.total_sessions > 1 ? `Session ${t.current_session || t.session_number || 1}/${t.total_sessions}` : "Single",
            skin_concern: t.skin_concern || "",
            cost: t.cost || 0,
            status: t.status,
        }))
        exportToCSV(
            `treatments-${new Date().toISOString().slice(0, 10)}`,
            [
                { label: "Date", key: "treatment_date" },
                { label: "Patient Name", key: "patient_name" },
                { label: "Patient Code", key: "patient_code" },
                { label: "Treatment", key: "treatment_name" },
                { label: "Session", key: "session" },
                { label: "Concern", key: "skin_concern" },
                { label: "Cost (₹)", key: "cost" },
                { label: "Status", key: "status" },
            ],
            rows
        )
        toast.success(`Exported ${filteredTreatments.length} treatments to CSV`)
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="relative flex-1 sm:max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        type="search"
                        placeholder="Search treatments..."
                        className="pl-9"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportCSV}
                    className="flex items-center justify-center gap-1.5 w-full sm:w-auto"
                >
                    <Download className="h-4 w-4" />
                    Export CSV
                </Button>
            </div>

            <div className="border rounded-lg overflow-x-auto">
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
                                    <TableCell>
                                        <div className="flex items-center gap-2">
                                            <span className="font-medium">{treatment.treatment_name}</span>
                                            {treatment.total_sessions && treatment.total_sessions > 1 && (
                                                <Badge variant="secondary" className="text-[10px] px-1.5 py-0 font-normal">
                                                    Session {treatment.current_session || treatment.session_number || 1}/{treatment.total_sessions}
                                                </Badge>
                                            )}
                                        </div>
                                    </TableCell>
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
