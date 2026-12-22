'use client'

import { format } from "date-fns"
import { MoreHorizontal, Eye } from "lucide-react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

interface Prescription {
    id: string
    created_at: string
}

interface PatientPrescriptionsListProps {
    prescriptions: Prescription[]
}

export function PatientPrescriptionsList({ prescriptions }: PatientPrescriptionsListProps) {
    if (!prescriptions || prescriptions.length === 0) {
        return <p className="text-muted-foreground text-sm">No prescriptions recorded yet.</p>
    }

    return (
        <div className="space-y-4">
            {prescriptions.map((prescription) => (
                <div key={prescription.id} className="flex items-center justify-between gap-2 border-b pb-4 last:border-0 last:pb-0">
                    <div className="min-w-0">
                        <div className="font-medium">Prescription</div>
                        <div className="text-sm text-muted-foreground">{format(new Date(prescription.created_at), "dd MMM yyyy")}</div>
                    </div>
                    <div className="flex items-center gap-2">
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" className="h-8 w-8 p-0">
                                    <span className="sr-only">Open menu</span>
                                    <MoreHorizontal className="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                                <DropdownMenuItem asChild>
                                    <Link href={`/prescriptions/${prescription.id}`}>
                                        <Eye className="mr-2 h-4 w-4" />
                                        View Details
                                    </Link>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            ))}
        </div>
    )
}
