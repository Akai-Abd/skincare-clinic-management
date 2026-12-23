"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Edit, Trash2, Eye, Search, Download } from "lucide-react"
import { Input } from "@/components/ui/input"
import { toast } from "sonner"
import { exportToCSV } from "@/lib/export-csv"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Patient } from "@/types"
import { deletePatient } from "@/actions/patients"

interface PatientsTableProps {
    patients: Patient[]
    totalCount?: number
    page?: number
    pageSize?: number
}

export function PatientsTable({
    patients: initialPatients,
    totalCount,
    page = 1,
    pageSize = 50,
}: PatientsTableProps) {
    const router = useRouter()
    const [patients, setPatients] = useState<Patient[]>(initialPatients)
    const [isDeleting, setIsDeleting] = useState(false)

    useEffect(() => {
        setPatients(initialPatients)
    }, [initialPatients])

    async function handleDelete(id: string) {
        setIsDeleting(true)
        try {
            const res = await deletePatient(id)

            if (!res.success) {
                toast.error(res.error || "Failed to delete patient")
                return
            }

            toast.success("Patient deleted successfully")
            setPatients(patients.filter((p) => p.id !== id))
            router.refresh()
        } catch (error) {
            toast.error("An error occurred")
            console.error(error)
        } finally {
            setIsDeleting(false)
        }
    }

    const searchParams = useSearchParams()
    const initialQuery = searchParams.get('q') || ""
    const [searchQuery, setSearchQuery] = useState(initialQuery)

    const filteredPatients = patients.filter(patient =>
        patient.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        patient.patient_code?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        patient.phone?.includes(searchQuery)
    )

    function handleExportCSV() {
        if (filteredPatients.length === 0) {
            toast.error("No patients to export")
            return
        }
        exportToCSV(
            `patients-${new Date().toISOString().slice(0, 10)}`,
            [
                { label: "Patient Code", key: "patient_code" },
                { label: "Full Name", key: "full_name" },
                { label: "Age", key: "age" },
                { label: "Gender", key: "gender" },
                { label: "Phone", key: "phone" },
                { label: "Email", key: "email" },
                { label: "Skin Type", key: "skin_type" },
                { label: "Status", key: "status" },
                { label: "Created At", key: "created_at" },
            ],
            filteredPatients as unknown as Record<string, unknown>[]
        )
        toast.success(`Exported ${filteredPatients.length} patients to CSV`)
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="relative flex-1 sm:max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        type="search"
                        placeholder="Search patients..."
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
            {filteredPatients.length === 0 ? (
                <div className="rounded-lg border py-10 text-center text-sm text-muted-foreground">
                    No patients found.
                </div>
            ) : (
                <>
                    <div className="space-y-3 md:hidden">
                        {filteredPatients.map((patient) => (
                            <div
                                key={patient.id}
                                className="space-y-3 rounded-lg border border-border bg-card p-3.5"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-3">
                                        <Avatar className="shrink-0">
                                            <AvatarImage src={patient.profile_photo_url} />
                                            <AvatarFallback>
                                                {patient.full_name?.substring(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                        </Avatar>
                                        <div className="min-w-0">
                                            <Link
                                                href={`/patients/${patient.id}`}
                                                className="block truncate font-medium text-foreground hover:underline"
                                            >
                                                {patient.full_name}
                                            </Link>
                                            <div className="truncate text-xs text-muted-foreground">
                                                {patient.patient_code}
                                            </div>
                                        </div>
                                    </div>
                                    <Badge
                                        variant={patient.status === "Active" ? "default" : "secondary"}
                                        className="shrink-0"
                                    >
                                        {patient.status || "Active"}
                                    </Badge>
                                </div>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    <div>
                                        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Age / Gender</div>
                                        <div className="text-foreground">
                                            {patient.age ? `${patient.age} / ` : ""}
                                            {patient.gender || "—"}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Phone</div>
                                        <div className="break-all text-foreground">{patient.phone || "—"}</div>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 pt-1">
                                    <Button variant="outline" size="sm" asChild className="flex-1">
                                        <Link href={`/patients/${patient.id}`}>
                                            <Eye className="mr-1.5 h-3.5 w-3.5" />
                                            View
                                        </Link>
                                    </Button>
                                    <Button variant="outline" size="sm" asChild className="flex-1">
                                        <Link href={`/patients/${patient.id}/edit`}>
                                            <Edit className="mr-1.5 h-3.5 w-3.5" />
                                            Edit
                                        </Link>
                                    </Button>
                                    <AlertDialog>
                                        <AlertDialogTrigger asChild>
                                            <Button
                                                variant="outline"
                                                size="icon"
                                                aria-label={`Delete patient ${patient.full_name}`}
                                                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </AlertDialogTrigger>
                                        <AlertDialogContent>
                                            <AlertDialogHeader>
                                                <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                                                <AlertDialogDescription>
                                                    This action cannot be undone. This will permanently delete the
                                                    patient record for <strong>{patient.full_name}</strong> and remove
                                                    their data from our servers.
                                                </AlertDialogDescription>
                                            </AlertDialogHeader>
                                            <AlertDialogFooter>
                                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                <AlertDialogAction
                                                    onClick={() => handleDelete(patient.id)}
                                                    disabled={isDeleting}
                                                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                                >
                                                    {isDeleting ? "Deleting..." : "Delete"}
                                                </AlertDialogAction>
                                            </AlertDialogFooter>
                                        </AlertDialogContent>
                                    </AlertDialog>
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="hidden overflow-x-auto rounded-lg border md:block">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Patient</TableHead>
                                    <TableHead>Age/Gender</TableHead>
                                    <TableHead>Phone</TableHead>
                                    <TableHead>Last Visit</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredPatients.map((patient) => (
                                <TableRow key={patient.id}>
                                    <TableCell>
                                        <div className="flex items-center gap-3">
                                            <Avatar>
                                                <AvatarImage src={patient.profile_photo_url} />
                                                <AvatarFallback>
                                                    {patient.full_name?.substring(0, 2).toUpperCase()}
                                                </AvatarFallback>
                                            </Avatar>
                                            <div>
                                                <div className="font-medium">{patient.full_name}</div>
                                                <div className="text-xs text-muted-foreground">
                                                    {patient.patient_code}
                                                </div>
                                            </div>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        {patient.age ? `${patient.age} / ` : ""}
                                        {patient.gender}
                                    </TableCell>
                                    <TableCell>{patient.phone}</TableCell>
                                    <TableCell>--</TableCell>
                                    <TableCell>
                                        <Badge
                                            variant={
                                                patient.status === "Active" ? "default" : "secondary"
                                            }
                                        >
                                            {patient.status || "Active"}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex justify-end items-center gap-2">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                asChild
                                                className="h-8 w-8 text-muted-foreground hover:text-primary"
                                            >
                                                <Link href={`/patients/${patient.id}`}>
                                                    <Eye className="h-4 w-4" />
                                                </Link>
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                asChild
                                                className="h-8 w-8 text-muted-foreground hover:text-primary"
                                            >
                                                <Link href={`/patients/${patient.id}/edit`}>
                                                    <Edit className="h-4 w-4" />
                                                </Link>
                                            </Button>

                                            <AlertDialog>
                                                <AlertDialogTrigger asChild>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </AlertDialogTrigger>
                                                <AlertDialogContent>
                                                    <AlertDialogHeader>
                                                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                                                        <AlertDialogDescription>
                                                            This action cannot be undone. This will permanently delete the
                                                            patient record for <strong>{patient.full_name}</strong> and remove
                                                            their data from our servers.
                                                        </AlertDialogDescription>
                                                    </AlertDialogHeader>
                                                    <AlertDialogFooter>
                                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                        <AlertDialogAction
                                                            onClick={() => handleDelete(patient.id)}
                                                            disabled={isDeleting}
                                                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                                        >
                                                            {isDeleting ? "Deleting..." : "Delete"}
                                                        </AlertDialogAction>
                                                    </AlertDialogFooter>
                                                </AlertDialogContent>
                                            </AlertDialog>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))}
                            </TableBody>
                        </Table>
                    </div>
                </>
            )}

            {totalCount !== undefined && Math.ceil(totalCount / pageSize) > 1 && (
                <div className="flex flex-col gap-2 px-2 py-2 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                    <span>
                        Showing {Math.min((page - 1) * pageSize + 1, totalCount)} to {Math.min(page * pageSize, totalCount)} of {totalCount} patients
                    </span>
                    <div className="flex items-center justify-between gap-2 sm:justify-end">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={page <= 1}
                            asChild={page > 1}
                        >
                            {page > 1 ? (
                                <Link href={`/patients?page=${page - 1}${initialQuery ? `&q=${encodeURIComponent(initialQuery)}` : ''}`}>Previous</Link>
                            ) : (
                                <span>Previous</span>
                            )}
                        </Button>
                        <span className="text-xs font-medium">
                            Page {page} of {Math.ceil(totalCount / pageSize)}
                        </span>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={page >= Math.ceil(totalCount / pageSize)}
                            asChild={page < Math.ceil(totalCount / pageSize)}
                        >
                            {page < Math.ceil(totalCount / pageSize) ? (
                                <Link href={`/patients?page=${page + 1}${initialQuery ? `&q=${encodeURIComponent(initialQuery)}` : ''}`}>Next</Link>
                            ) : (
                                <span>Next</span>
                            )}
                        </Button>
                    </div>
                </div>
            )}
        </div>
    )
}
