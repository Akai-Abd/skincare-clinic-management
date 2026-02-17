"use client"

import { useState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useFieldArray } from "react-hook-form"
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
import { createClient } from "@/lib/supabase/client"
import { Loader2, Plus, Trash2, Save } from "lucide-react"
import { toast } from "sonner"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

const prescriptionSchema = z.object({
    notes: z.string().optional(),
    items: z.array(z.object({
        medicine_id: z.string().min(1, "Medicine is required"),
        medicine_name: z.string(), // store name for display/redundancy
        dosage: z.string().min(1, "Dosage is required"),
        frequency: z.string().min(1, "Frequency is required"),
        duration: z.string().min(1, "Duration is required"),
        instructions: z.string().optional(),
    })).min(1, "At least one medicine is required"),
})

type PrescriptionFormValues = z.infer<typeof prescriptionSchema>

export function PrescriptionForm({ patientId, appointmentId }: { patientId: string, appointmentId?: string }) {
    const router = useRouter()
    const supabase = createClient()
    const [loading, setLoading] = useState(false)
    const [medicines, setMedicines] = useState<any[]>([])

    // Fetch medicines for dropdown
    useEffect(() => {
        async function fetchMedicines() {
            const { data } = await supabase.from('medicine_catalog').select('*').order('name')
            if (data) setMedicines(data)
        }
        fetchMedicines()
    }, [])

    const form = useForm<PrescriptionFormValues>({
        resolver: zodResolver(prescriptionSchema),
        defaultValues: {
            notes: "",
            items: [{ medicine_id: "", medicine_name: "", dosage: "1 tablet", frequency: "Twice daily", duration: "5 days", instructions: "After food" }]
        },
    })

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "items",
    })

    async function onSubmit(data: PrescriptionFormValues) {
        setLoading(true)
        try {
            // 1. Create Prescription
            const { data: prescription, error: presError } = await supabase
                .from('prescriptions')
                .insert({
                    patient_id: patientId,
                    appointment_id: appointmentId || null,
                    notes: data.notes,
                    // doctor_id is handled by RLS or defaulting to current user usually, 
                    // but if table requires it explicitly and we have auth:
                    // We'll rely on backend trigger or RLS defaults if possible, 
                    // matches previous implementation style.
                    // Actually, let's just get user id to be safe if table allows it.
                })
                .select()
                .single()

            if (presError) throw presError

            // 2. Create Items
            const itemsToInsert = data.items.map(item => ({
                prescription_id: prescription.id,
                medicine_id: item.medicine_id,
                medicine_name: medicines.find(m => m.id === item.medicine_id)?.name || "Unknown",
                dosage: item.dosage,
                frequency: item.frequency,
                duration: item.duration,
                instructions: item.instructions,
            }))

            const { error: itemsError } = await supabase
                .from('prescription_items')
                .insert(itemsToInsert)

            if (itemsError) throw itemsError

            toast.success("Prescription created successfully")
            router.push(`/prescriptions/${prescription.id}/print`) // Redirect to print view
            router.refresh()

        } catch (error: any) {
            toast.error("Failed to save prescription: " + error.message)
            console.error(error)
        } finally {
            setLoading(false)
        }
    }

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                <Card>
                    <CardHeader>
                        <CardTitle>Prescription Details</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <FormField
                            control={form.control}
                            name="notes"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Clinical Notes / Diagnosis</FormLabel>
                                    <FormControl>
                                        <Textarea placeholder="e.g. Acme Vulgaris - Mild" {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </CardContent>
                </Card>

                <div className="space-y-4">
                    {fields.map((field, index) => (
                        <Card key={field.id}>
                            <CardContent className="pt-6">
                                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                                    <FormField
                                        control={form.control}
                                        name={`items.${index}.medicine_id`}
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Medicine</FormLabel>
                                                <Select onValueChange={field.onChange} defaultValue={field.value}>
                                                    <FormControl>
                                                        <SelectTrigger>
                                                            <SelectValue placeholder="Select medicine" />
                                                        </SelectTrigger>
                                                    </FormControl>
                                                    <SelectContent>
                                                        {medicines.map(med => (
                                                            <SelectItem key={med.id} value={med.id}>
                                                                {med.name} ({med.stock} left)
                                                            </SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name={`items.${index}.dosage`}
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Dosage</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="e.g. 1 Tablet" {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name={`items.${index}.frequency`}
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Frequency</FormLabel>
                                                <Select onValueChange={field.onChange} defaultValue={field.value}>
                                                    <FormControl>
                                                        <SelectTrigger>
                                                            <SelectValue placeholder="Select frequency" />
                                                        </SelectTrigger>
                                                    </FormControl>
                                                    <SelectContent>
                                                        <SelectItem value="Once daily">Once daily (0-0-1)</SelectItem>
                                                        <SelectItem value="Twice daily">Twice daily (1-0-1)</SelectItem>
                                                        <SelectItem value="Thrice daily">Thrice daily (1-1-1)</SelectItem>
                                                        <SelectItem value="SOS">SOS (As needed)</SelectItem>
                                                        <SelectItem value="Alternate days">Alternate days</SelectItem>
                                                        <SelectItem value="Weekly">Weekly</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name={`items.${index}.duration`}
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Duration</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="e.g. 5 days" {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name={`items.${index}.instructions`}
                                        render={({ field }) => (
                                            <FormItem className="md:col-span-2 lg:col-span-1">
                                                <FormLabel>Instructions</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="e.g. After food" {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                    <div className="flex items-end justify-end">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => remove(index)}
                                            className="text-destructive hover:bg-destructive/10"
                                            disabled={fields.length === 1}
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    ))}
                </div>

                <div className="flex gap-4">
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => append({ medicine_id: "", medicine_name: "", dosage: "", frequency: "", duration: "", instructions: "" })}
                    >
                        <Plus className="mr-2 h-4 w-4" /> Add Medicine
                    </Button>
                    <Button type="submit" disabled={loading} className="bg-gradient-to-r from-teal-400 to-blue-500 hover:from-teal-500 hover:to-blue-600 border-0">
                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        <Save className="mr-2 h-4 w-4" /> Save Prescription
                    </Button>
                </div>
            </form>
        </Form>
    )
}
