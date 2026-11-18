"use client"

import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Loader2 } from "lucide-react"
import { Medicine } from "@/types"

const medicineSchema = z.object({
    name: z.string().min(2, "Name is required"),
    category: z.string().min(1, "Category is required"),
    stock: z.coerce.number().min(0, "Stock cannot be negative"),
    unit_price: z.coerce.number().min(0, "Price cannot be negative"),
    min_stock_alert: z.coerce.number().min(0, "Threshold cannot be negative").default(10),
    description: z.string().optional(),
})

export type MedicineFormValues = z.infer<typeof medicineSchema>

interface MedicineFormProps {
    initialData?: Medicine | null
    onSubmit: (values: MedicineFormValues) => Promise<void>
    submitLabel?: string
}

export function MedicineForm({ initialData, onSubmit, submitLabel = "Save Medicine" }: MedicineFormProps) {
    const [loading, setLoading] = useState(false)

    const form = useForm<MedicineFormValues>({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        resolver: zodResolver(medicineSchema) as any,
        defaultValues: {
            name: initialData?.name || "",
            category: initialData?.category || "",
            stock: initialData?.stock || 0,
            unit_price: initialData?.unit_price || 0,
            min_stock_alert: initialData?.min_stock_alert ?? 10,
            description: initialData?.description || "",
        },
    })

    const handleSubmit = async (values: MedicineFormValues) => {
        setLoading(true)
        try {
            await onSubmit(values)
        } finally {
            setLoading(false)
        }
    }

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-8">
                <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>Medicine Name</FormLabel>
                            <FormControl>
                                <Input placeholder="e.g. Amoxicillin 500mg" {...field} />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />

                <div className="grid grid-cols-2 gap-4">
                    <FormField
                        control={form.control}
                        name="category"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Category</FormLabel>
                                <Select onValueChange={field.onChange} defaultValue={field.value}>
                                    <FormControl>
                                        <SelectTrigger>
                                            <SelectValue placeholder="Select category" />
                                        </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                        <SelectItem value="Antibiotic">Antibiotic</SelectItem>
                                        <SelectItem value="Antifungal">Antifungal</SelectItem>
                                        <SelectItem value="Painkiller">Painkiller</SelectItem>
                                        <SelectItem value="Cream">Cream</SelectItem>
                                        <SelectItem value="Lotion">Lotion</SelectItem>
                                        <SelectItem value="Gel">Gel</SelectItem>
                                        <SelectItem value="Supplement">Supplement</SelectItem>
                                    </SelectContent>
                                </Select>
                                <FormMessage />
                            </FormItem>
                        )}
                    />

                    <FormField
                        control={form.control}
                        name="stock"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Initial Stock</FormLabel>
                                <FormControl>
                                    <Input type="number" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <FormField
                        control={form.control}
                        name="unit_price"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Unit Price (₹)</FormLabel>
                                <FormControl>
                                    <Input type="number" step="0.01" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />

                    <FormField
                        control={form.control}
                        name="min_stock_alert"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Low Stock Alert Threshold</FormLabel>
                                <FormControl>
                                    <Input type="number" placeholder="10" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>

                <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>Description / Usage</FormLabel>
                            <FormControl>
                                <Textarea
                                    placeholder="e.g. Apply twice daily..."
                                    className="resize-none"
                                    {...field}
                                />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />

                <Button type="submit" disabled={loading}>
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {submitLabel}
                </Button>
            </form>
        </Form>
    )
}
