'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Calendar } from "@/components/ui/calendar"
import { cn } from "@/lib/utils"
import { format } from "date-fns"
import { CalendarIcon, Loader2, ArrowLeft, Upload } from "lucide-react"
import { toast } from "sonner"
import { createClient } from '@/lib/supabase/client'
import { PatientCombobox } from "@/components/patients/PatientCombobox"
import Link from 'next/link'

const treatmentSchema = z.object({
    patient_id: z.string().min(1, "Please select a patient."),
    treatment_date: z.date(),
    treatment_name: z.string().min(2, "Treatment name is required"),
    skin_concern: z.string().optional(),
    cost: z.string().optional(),
    session_number: z.number().min(1, "Session number must be at least 1"),
    total_sessions: z.number().min(1, "Total sessions must be at least 1"),
    doctor_notes: z.string().optional(),
})

export default function NewTreatmentPage() {
    const router = useRouter()
    const searchParams = useSearchParams()
    const defaultPatientId = searchParams.get('patientId')

    const [loading, setLoading] = useState(false)
    const [files, setFiles] = useState<FileList | null>(null)
    const supabase = createClient()

    const form = useForm<z.infer<typeof treatmentSchema>>({
        resolver: zodResolver(treatmentSchema),
        defaultValues: {
            patient_id: defaultPatientId || "",
            treatment_name: "",
            skin_concern: "",
            cost: "",
            session_number: 1,
            total_sessions: 1,
            doctor_notes: "",
        },
    })

    async function onSubmit(values: z.infer<typeof treatmentSchema>) {
        setLoading(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error("Not authenticated")

            const photoUrls: string[] = []

            const ALLOWED_MIME_TO_EXT: Record<string, string> = {
                'image/jpeg': 'jpg',
                'image/png': 'png',
                'image/webp': 'webp',
                'image/gif': 'gif',
            }
            const MAX_FILE_SIZE = 5 * 1024 * 1024

            if (files && files.length > 0) {
                for (let i = 0; i < files.length; i++) {
                    const file = files[i]
                    const fileExt = ALLOWED_MIME_TO_EXT[file.type]
                    if (!fileExt) {
                        toast.error(`Unsupported image type for ${file.name}`)
                        continue
                    }
                    if (file.size > MAX_FILE_SIZE) {
                        toast.error(`${file.name} exceeds 5MB limit`)
                        continue
                    }
                    const fileName = `${crypto.randomUUID()}.${fileExt}`
                    const filePath = `${user.id}/${fileName}`

                    const { error: uploadError } = await supabase.storage
                        .from('treatment-photos')
                        .upload(filePath, file, { contentType: file.type })

                    if (uploadError) {
                        toast.error(`Failed to upload ${file.name}`)
                        continue
                    }

                    const { data: { publicUrl } } = supabase.storage
                        .from('treatment-photos')
                        .getPublicUrl(filePath)

                    photoUrls.push(publicUrl)
                }
            }

            const parsedCost = values.cost ? Number.parseFloat(values.cost) : null
            const { error } = await supabase.from('treatments').insert({
                doctor_id: user.id,
                patient_id: values.patient_id,
                treatment_date: values.treatment_date.toISOString(),
                treatment_name: values.treatment_name,
                skin_concern: values.skin_concern,
                cost: parsedCost !== null && Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : null,
                current_session: values.session_number,
                total_sessions: values.total_sessions,
                doctor_notes: values.doctor_notes,
                status: 'Planned',
                before_photos: photoUrls
            })

            if (error) {
                toast.error(error.message)
                return
            }

            toast.success("Treatment recorded successfully")
            router.push(`/treatments`)
            router.refresh()
        } catch (error) {
            toast.error("Failed to save treatment")
            console.error(error)
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="space-y-6 max-w-2xl mx-auto">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href="/treatments"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">New Treatment</h1>
                    <p className="text-muted-foreground">Record a new treatment for a patient.</p>
                </div>
            </div>

            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
                    <FormField
                        control={form.control}
                        name="patient_id"
                        render={({ field }) => (
                            <FormItem className="flex flex-col">
                                <FormLabel>Patient</FormLabel>
                                <FormControl>
                                    <PatientCombobox
                                        value={field.value}
                                        onChange={field.onChange}
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />

                    <div className="grid gap-4 md:grid-cols-2">
                        <FormField
                            control={form.control}
                            name="treatment_date"
                            render={({ field }) => (
                                <FormItem className="flex flex-col">
                                    <FormLabel>Date</FormLabel>
                                    <Popover>
                                        <PopoverTrigger asChild>
                                            <FormControl>
                                                <Button
                                                    variant={"outline"}
                                                    className={cn(
                                                        "w-full pl-3 text-left font-normal",
                                                        !field.value && "text-muted-foreground"
                                                    )}
                                                >
                                                    {field.value ? (
                                                        format(field.value, "PPP")
                                                    ) : (
                                                        <span>Pick a date</span>
                                                    )}
                                                    <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                                                </Button>
                                            </FormControl>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-auto p-0" align="start">
                                            <Calendar
                                                mode="single"
                                                selected={field.value}
                                                onSelect={field.onChange}
                                                disabled={(date) =>
                                                    date > new Date() || date < new Date("1900-01-01")
                                                }
                                                initialFocus
                                            />
                                        </PopoverContent>
                                    </Popover>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <FormField
                            control={form.control}
                            name="treatment_name"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Treatment Name</FormLabel>
                                    <FormControl>
                                        <Input placeholder="e.g. Chemical Peel" {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                        <FormField
                            control={form.control}
                            name="skin_concern"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Skin Concern</FormLabel>
                                    <Select onValueChange={field.onChange} defaultValue={field.value}>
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
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="cost"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Cost</FormLabel>
                                    <FormControl>
                                        <Input type="number" placeholder="0.00" {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                        <FormField
                            control={form.control}
                            name="session_number"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Session Number</FormLabel>
                                    <FormControl>
                                        <Input
                                            type="number"
                                            min={1}
                                            placeholder="1"
                                            {...field}
                                            onChange={(e) => field.onChange(parseInt(e.target.value, 10) || 1)}
                                        />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="total_sessions"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Total Sessions in Course</FormLabel>
                                    <FormControl>
                                        <Input
                                            type="number"
                                            min={1}
                                            placeholder="1"
                                            {...field}
                                            onChange={(e) => field.onChange(parseInt(e.target.value, 10) || 1)}
                                        />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>

                    <FormField
                        control={form.control}
                        name="doctor_notes"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Doctor&apos;s Notes</FormLabel>
                                <FormControl>
                                    <Textarea
                                        placeholder="Observations, procedure details..."
                                        className="resize-none h-32"
                                        {...field}
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />

                    <div className="space-y-4">
                        <FormLabel>Before Photos</FormLabel>
                        <div className="flex items-center gap-4">
                            <div className="relative border-2 border-dashed rounded-lg p-6 w-full flex flex-col items-center justify-center cursor-pointer hover:bg-muted/50 transition-colors">
                                <Upload className="h-8 w-8 text-muted-foreground mb-2" />
                                <span className="text-sm text-muted-foreground">Click to select photos</span>
                                <Input
                                    type="file"
                                    multiple
                                    accept="image/*"
                                    onChange={(e) => setFiles(e.target.files)}
                                    className="hidden"
                                    id="photo-upload"
                                />
                                <label htmlFor="photo-upload" className="absolute inset-0 cursor-pointer" />
                            </div>
                        </div>
                        {files && files.length > 0 && (
                            <p className="text-sm text-green-500">{files.length} file(s) selected</p>
                        )}
                    </div>

                    <Button type="submit" disabled={loading}>
                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Save Treatment
                    </Button>
                </form>
            </Form>
        </div>
    )
}
