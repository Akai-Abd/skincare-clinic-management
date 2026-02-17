'use client'

import { format } from "date-fns"
import { MoreHorizontal, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useState } from "react"

interface Appointment {
    id: string
    appointment_date: string
    type: string
    status: string
}

interface PatientAppointmentsListProps {
    appointments: Appointment[]
}

export function PatientAppointmentsList({ appointments }: PatientAppointmentsListProps) {
    const router = useRouter()
    const supabase = createClient()
    const [deleteId, setDeleteId] = useState<string | null>(null)

    async function handleDelete() {
        if (!deleteId) return

        try {
            const { error } = await supabase
                .from("appointments")
                .delete()
                .eq("id", deleteId)

            if (error) {
                toast.error("Failed to delete appointment")
                console.error(error)
                return
            }

            toast.success("Appointment deleted successfully")
            router.refresh()
        } catch (error) {
            toast.error("An error occurred")
            console.error(error)
        } finally {
            setDeleteId(null)
        }
    }

    if (!appointments || appointments.length === 0) {
        return <p className="text-muted-foreground text-sm">No appointments scheduled.</p>
    }

    return (
        <div className="space-y-4">
            {appointments.map((apt) => (
                <div key={apt.id} className="flex items-center justify-between border-b pb-4 last:border-0 last:pb-0">
                    <div>
                        <div className="font-medium">{format(new Date(apt.appointment_date), "dd MMM yyyy")}</div>
                        <div className="text-sm text-muted-foreground">{apt.type}</div>
                    </div>
                    <div className="flex items-center gap-2">
                        <Badge variant={apt.status === 'completed' ? 'default' : 'secondary'}>{apt.status}</Badge>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" className="h-8 w-8 p-0">
                                    <span className="sr-only">Open menu</span>
                                    <MoreHorizontal className="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    className="text-destructive"
                                    onClick={() => setDeleteId(apt.id)}
                                >
                                    <Trash2 className="mr-2 h-4 w-4" />
                                    Delete
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            ))}

            <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This action cannot be undone. This will permanently delete this
                            appointment record.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleDelete}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
