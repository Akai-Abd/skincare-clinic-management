'use client'

import { format } from "date-fns"
import { MoreHorizontal, Trash2, Eye } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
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

interface Prescription {
    id: string
    created_at: string
}

interface PatientPrescriptionsListProps {
    prescriptions: Prescription[]
}

export function PatientPrescriptionsList({ prescriptions }: PatientPrescriptionsListProps) {
    const router = useRouter()
    const supabase = createClient()
    const [deleteId, setDeleteId] = useState<string | null>(null)

    async function handleDelete() {
        if (!deleteId) return

        try {
            const { error } = await supabase
                .from("prescriptions")
                .delete()
                .eq("id", deleteId)

            if (error) {
                toast.error("Failed to delete prescription")
                console.error(error)
                return
            }

            toast.success("Prescription deleted successfully")
            router.refresh()
        } catch (error) {
            toast.error("An error occurred")
            console.error(error)
        } finally {
            setDeleteId(null)
        }
    }

    if (!prescriptions || prescriptions.length === 0) {
        return <p className="text-muted-foreground text-sm">No prescriptions recorded yet.</p>
    }

    return (
        <div className="space-y-4">
            {prescriptions.map((prescription) => (
                <div key={prescription.id} className="flex items-center justify-between border-b pb-4 last:border-0 last:pb-0">
                    <div>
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
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    className="text-destructive"
                                    onClick={() => setDeleteId(prescription.id)}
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
                            prescription record.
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
