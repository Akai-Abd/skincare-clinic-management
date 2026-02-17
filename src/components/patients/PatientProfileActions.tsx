'use client'

import { Button } from "@/components/ui/button"
import { Edit, Plus, Trash2, ArrowLeft } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"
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

interface PatientProfileActionsProps {
    patientId: string
    patientName: string
}

export function PatientProfileActions({ patientId, patientName }: PatientProfileActionsProps) {
    const router = useRouter()
    const supabase = createClient()

    async function handleDelete() {
        try {
            const { error } = await supabase
                .from("patients")
                .delete()
                .eq("id", patientId)

            if (error) {
                toast.error("Failed to delete patient")
                console.error(error)
                return
            }

            toast.success("Patient deleted successfully")
            router.push("/patients")
            router.refresh()
        } catch (error) {
            toast.error("An error occurred")
            console.error(error)
        }
    }

    return (
        <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
                <Link href={`/patients/${patientId}/edit`}>
                    <Edit className="mr-2 h-4 w-4" />
                    Edit Profile
                </Link>
            </Button>
            <Button size="sm" variant="outline" asChild>
                <Link href={`/prescriptions/new?patientId=${patientId}`}>
                    <Plus className="mr-2 h-4 w-4" />
                    Prescription
                </Link>
            </Button>
            <Button size="sm" asChild>
                <Link href={`/treatments/new?patientId=${patientId}`}>
                    <Plus className="mr-2 h-4 w-4" />
                    Treatment
                </Link>
            </Button>

            <AlertDialog>
                <AlertDialogTrigger asChild>
                    <Button variant="destructive" size="sm">
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                    </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This action cannot be undone. This will permanently delete the
                            patient record for <strong>{patientName}</strong> and remove
                            all associated data (appointments, treatments, etc.).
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
