"use client"

import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { ArrowLeft } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import Link from "next/link"
import { MedicineForm, MedicineFormValues } from "@/components/medicines/MedicineForm"

export default function NewMedicinePage() {
    const router = useRouter()
    const supabase = createClient()

    async function onSubmit(values: MedicineFormValues) {
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) {
                toast.error("Not authenticated")
                return
            }

            const { error } = await supabase.from('medicine_catalog').insert({
                doctor_id: user.id,
                name: values.name,
                category: values.category,
                stock: values.stock,
                unit_price: values.unit_price,
                min_stock_alert: values.min_stock_alert ?? 10,
                description: values.description,
            })

            if (error) {
                toast.error(error.message)
                return
            }

            toast.success("Medicine added")
            router.push("/medicines")
            router.refresh()
        } catch (error) {
            toast.error("Failed to add medicine")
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
                    <h1 className="text-3xl font-bold tracking-tight">Add Medicine</h1>
                    <p className="text-muted-foreground">Add a new item to the inventory.</p>
                </div>
            </div>

            <MedicineForm onSubmit={onSubmit} />
        </div>
    )
}
