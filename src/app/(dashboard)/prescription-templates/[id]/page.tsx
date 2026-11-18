'use client'

import { useState, useEffect } from 'react'
import { useRouter, useParams } from 'next/navigation'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ArrowLeft, Loader2, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { createClient } from '@/lib/supabase/client'
import Link from 'next/link'

const medicineItemSchema = z.object({
    medicine_name: z.string().min(1, "Medicine name is required"),
    dosage: z.string().optional(),
    frequency: z.string().optional(),
    duration: z.string().optional(),
    instructions: z.string().optional(),
})

const templateSchema = z.object({
    template_name: z.string().min(2, "Template name is required"),
    skin_concern: z.string().optional(),
    medicines: z.array(medicineItemSchema).min(1, "At least one medicine is required"),
})

interface CatalogMedicineItem {
    id: string
    name: string
    default_dosage?: string
    default_frequency?: string
    default_instructions?: string
}

type MedicineItem = z.infer<typeof medicineItemSchema>

export default function EditPrescriptionTemplatePage() {
    const router = useRouter()
    const params = useParams()
    const id = params.id as string
    const [loading, setLoading] = useState(false)
    const [pageLoading, setPageLoading] = useState(true)
    const [catalogMedicines, setCatalogMedicines] = useState<CatalogMedicineItem[]>([])
    const supabase = createClient()

    const form = useForm<z.infer<typeof templateSchema>>({
        resolver: zodResolver(templateSchema),
        defaultValues: {
            template_name: "",
            skin_concern: "",
            medicines: [{ medicine_name: "", dosage: "", frequency: "", duration: "", instructions: "" }],
        },
    })

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "medicines",
    })

    useEffect(() => {
        const fetchData = async () => {
            const [{ data: template }, { data: meds }] = await Promise.all([
                supabase.from('prescription_templates').select('*').eq('id', id).single(),
                supabase.from('medicine_catalog').select('id, name, default_dosage, default_frequency, default_instructions').order('name'),
            ])

            if (meds) setCatalogMedicines(meds as CatalogMedicineItem[])

            if (template) {
                form.reset({
                    template_name: template.template_name || "",
                    skin_concern: template.skin_concern || "",
                    medicines: Array.isArray(template.medicines) && template.medicines.length > 0
                        ? (template.medicines as unknown as MedicineItem[])
                        : [{ medicine_name: "", dosage: "", frequency: "", duration: "", instructions: "" }],
                })
            }
            setPageLoading(false)
        }
        fetchData()
    }, [id, supabase, form])

    function handleMedicineSelect(index: number, medicineName: string) {
        const med = catalogMedicines.find(m => m.name === medicineName)
        if (med) {
            form.setValue(`medicines.${index}.medicine_name`, med.name)
            form.setValue(`medicines.${index}.dosage`, med.default_dosage || "")
            form.setValue(`medicines.${index}.frequency`, med.default_frequency || "")
            form.setValue(`medicines.${index}.instructions`, med.default_instructions || "")
        }
    }

    async function onSubmit(values: z.infer<typeof templateSchema>) {
        setLoading(true)
        try {
            const { error } = await supabase.from('prescription_templates').update({
                template_name: values.template_name,
                skin_concern: values.skin_concern,
                medicines: values.medicines,
            }).eq('id', id)

            if (error) {
                toast.error(error.message)
                return
            }

            toast.success("Template updated successfully")
            router.push('/prescription-templates')
            router.refresh()
        } catch (error) {
            toast.error("Failed to update template")
            console.error(error)
        } finally {
            setLoading(false)
        }
    }

    if (pageLoading) {
        return (
            <div className="flex items-center justify-center h-64">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
        )
    }

    return (
        <div className="space-y-6 max-w-2xl mx-auto">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href="/prescription-templates"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Edit Template</h1>
                    <p className="text-muted-foreground">Update this prescription template.</p>
                </div>
            </div>

            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
                    <div className="grid gap-4 md:grid-cols-2">
                        <FormField
                            control={form.control}
                            name="template_name"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Template Name</FormLabel>
                                    <FormControl>
                                        <Input placeholder="e.g. Acne Basic Plan" {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="skin_concern"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Skin Concern</FormLabel>
                                    <Select onValueChange={field.onChange} value={field.value}>
                                        <FormControl>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Select concern" />
                                            </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                            <SelectItem value="Acne">Acne</SelectItem>
                                            <SelectItem value="Pigmentation">Pigmentation</SelectItem>
                                            <SelectItem value="Aging">Aging</SelectItem>
                                            <SelectItem value="Scars">Scars</SelectItem>
                                            <SelectItem value="Hair Fall">Hair Fall</SelectItem>
                                            <SelectItem value="Eczema">Eczema</SelectItem>
                                            <SelectItem value="General">General</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>

                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <FormLabel className="text-base">Medicines</FormLabel>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => append({ medicine_name: "", dosage: "", frequency: "", duration: "", instructions: "" })}
                            >
                                <Plus className="mr-2 h-4 w-4" /> Add Medicine
                            </Button>
                        </div>

                        {fields.map((field, index) => (
                            <div key={field.id} className="rounded-lg border p-4 space-y-4">
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-medium text-muted-foreground">Medicine {index + 1}</span>
                                    {fields.length > 1 && (
                                        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => remove(index)}>
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    )}
                                </div>
                                <div className="grid gap-3 md:grid-cols-2">
                                    <FormField
                                        control={form.control}
                                        name={`medicines.${index}.medicine_name`}
                                        render={({ field: f }) => (
                                            <FormItem>
                                                <FormLabel>Name</FormLabel>
                                                <Select onValueChange={(val) => { f.onChange(val); handleMedicineSelect(index, val) }} value={f.value}>
                                                    <FormControl>
                                                        <SelectTrigger>
                                                            <SelectValue placeholder="Select medicine" />
                                                        </SelectTrigger>
                                                    </FormControl>
                                                    <SelectContent>
                                                        {catalogMedicines.map(m => (
                                                            <SelectItem key={m.id} value={m.name}>{m.name}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name={`medicines.${index}.dosage`}
                                        render={({ field: f }) => (
                                            <FormItem>
                                                <FormLabel>Dosage</FormLabel>
                                                <FormControl><Input placeholder="e.g. 500mg" {...f} /></FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name={`medicines.${index}.frequency`}
                                        render={({ field: f }) => (
                                            <FormItem>
                                                <FormLabel>Frequency</FormLabel>
                                                <FormControl><Input placeholder="e.g. Twice daily" {...f} /></FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name={`medicines.${index}.duration`}
                                        render={({ field: f }) => (
                                            <FormItem>
                                                <FormLabel>Duration</FormLabel>
                                                <FormControl><Input placeholder="e.g. 7 days" {...f} /></FormControl>
                                            </FormItem>
                                        )}
                                    />
                                </div>
                                <FormField
                                    control={form.control}
                                    name={`medicines.${index}.instructions`}
                                    render={({ field: f }) => (
                                        <FormItem>
                                            <FormLabel>Instructions</FormLabel>
                                            <FormControl>
                                                <Textarea placeholder="Special instructions..." className="resize-none h-16" {...f} />
                                            </FormControl>
                                        </FormItem>
                                    )}
                                />
                            </div>
                        ))}
                    </div>

                    <Button type="submit" disabled={loading}>
                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Update Template
                    </Button>
                </form>
            </Form>
        </div>
    )
}
