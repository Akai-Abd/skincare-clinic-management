"use client"

import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { ArrowLeft } from "lucide-react"
import { toast } from "sonner"
import { updateMedicine } from "@/actions/medicines"
import Link from "next/link"
import { MedicineForm, MedicineFormValues } from "@/components/medicines/MedicineForm"
import { Medicine } from "@/types"

interface MedicineEditFormProps {
    medicine: Medicine
}

export function MedicineEditForm({ medicine }: MedicineEditFormProps) {
    const router = useRouter()

    async function onSubmit(values: MedicineFormValues) {
        try {
            const res = await updateMedicine(medicine.id, {
                name: values.name,
                category: values.category,
                stock: values.stock,
                unit_price: values.unit_price,
                min_stock_alert: values.min_stock_alert ?? 10,
                description: values.description,
            })

            if (!res.success) {
                toast.error(res.error || "Failed to update medicine")
                return
            }

            toast.success("Medicine updated")
            router.push("/medicines")
            router.refresh()
        } catch (error) {
            toast.error("Failed to update medicine")
            console.error(error)
        }
    }

    return (
        <div className="space-y-6 max-w-2xl mx-auto p-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href="/medicines"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Edit Medicine</h1>
                    <p className="text-muted-foreground">Update medicine details.</p>
                </div>
            </div>

            <MedicineForm initialData={medicine} onSubmit={onSubmit} submitLabel="Update Medicine" />
        </div>
    )
}
