"use client"

import { useState } from 'react'
import { useRouter } from 'next/navigation'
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { toast } from "sonner"
import { createClient } from '@/lib/supabase/client'
import { Loader2 } from "lucide-react"
import { Patient } from "@/types"

const patientSchema = z.object({
    full_name: z.string().min(2, { message: "Name must be at least 2 characters." }),
    phone: z.string().min(10, { message: "Phone number must be at least 10 digits." }),
    email: z.string().email().optional().or(z.literal('')),
    date_of_birth: z.string().optional(),
    gender: z.enum(["Male", "Female", "Other"]),
    address_street: z.string().optional(),
    address_city: z.string().optional(),
    skin_type: z.string().optional(),
    medical_history: z.string().optional(),
    allergies: z.string().optional(),
})

type PatientFormValues = z.infer<typeof patientSchema>

interface PatientFormProps {
    initialData?: Patient
    onSuccess?: () => void
}

export function PatientForm({ initialData, onSuccess }: PatientFormProps) {
    const router = useRouter()
    const [loading, setLoading] = useState(false)
    const supabase = createClient()

    const form = useForm<PatientFormValues>({
        resolver: zodResolver(patientSchema),
        defaultValues: {
            full_name: initialData?.full_name || "",
            phone: initialData?.phone || "",
            email: initialData?.email || "",
            date_of_birth: initialData?.date_of_birth || "",
            gender: (initialData?.gender as "Male" | "Female" | "Other") || "Female",
            address_street: initialData?.address_street || initialData?.address || "",
            address_city: initialData?.address_city || "",
            skin_type: initialData?.skin_type || "",
            medical_history: initialData?.medical_history || "",
            allergies: initialData?.allergies ? (Array.isArray(initialData.allergies) ? initialData.allergies.join(', ') : initialData.allergies) : "",
        },
    })

    // Fix default values properly
    if (initialData) {
        // We need to map properly if keys differ
        // But let's assume keys match mostly
    }

    async function onSubmit(values: PatientFormValues) {
        setLoading(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()

            if (!user) throw new Error("Not authenticated")

            // Calculate age if DOB provided
            let age = null
            if (values.date_of_birth) {
                const birthDate = new Date(values.date_of_birth)
                const today = new Date()
                age = today.getFullYear() - birthDate.getFullYear()
                const m = today.getMonth() - birthDate.getMonth()
                if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
                    age--
                }
            }

            const dataToUpsert = {
                doctor_id: user.id,
                full_name: values.full_name,
                phone: values.phone,
                email: values.email || null,
                date_of_birth: values.date_of_birth || null,
                age: age,
                gender: values.gender,
                address_street: values.address_street,
                address_city: values.address_city,
                skin_type: values.skin_type,
                medical_history: values.medical_history,
                allergies: values.allergies ? values.allergies.split(',').map(s => s.trim()) : [],
            }

            let error;

            if (initialData?.id) {
                const res = await supabase.from('patients').update(dataToUpsert).eq('id', initialData.id)
                error = res.error
            } else {
                const res = await supabase.from('patients').insert({
                    ...dataToUpsert,
                    patient_code: `PT-${Date.now().toString().slice(-6)}`
                })
                error = res.error
            }

            if (error) {
                toast.error(error.message)
                return
            }

            toast.success(initialData ? "Patient updated successfully" : "Patient created successfully")
            if (onSuccess) onSuccess()
            else {
                router.push('/patients')
                router.refresh()
            }
        } catch (error: any) {
            toast.error("Failed to save patient")
            console.error(error)
        } finally {
            setLoading(false)
        }
    }

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
                <div className="grid gap-4 md:grid-cols-2">
                    <FormField
                        control={form.control}
                        name="full_name"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Full Name *</FormLabel>
                                <FormControl>
                                    <Input placeholder="Jane Doe" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="phone"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Phone Number *</FormLabel>
                                <FormControl>
                                    <Input placeholder="+1 234 567 890" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                    <FormField
                        control={form.control}
                        name="email"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Email</FormLabel>
                                <FormControl>
                                    <Input placeholder="jane@example.com" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="date_of_birth"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Date of Birth</FormLabel>
                                <FormControl>
                                    <Input type="date" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>

                <FormField
                    control={form.control}
                    name="gender"
                    render={({ field }) => (
                        <FormItem className="space-y-3">
                            <FormLabel>Gender *</FormLabel>
                            <FormControl>
                                <RadioGroup
                                    onValueChange={field.onChange}
                                    defaultValue={field.value}
                                    className="flex flex-col space-y-1 sm:flex-row sm:space-x-4 sm:space-y-0"
                                >
                                    <FormItem className="flex items-center space-x-3 space-y-0">
                                        <FormControl>
                                            <RadioGroupItem value="Female" />
                                        </FormControl>
                                        <FormLabel className="font-normal">
                                            Female
                                        </FormLabel>
                                    </FormItem>
                                    <FormItem className="flex items-center space-x-3 space-y-0">
                                        <FormControl>
                                            <RadioGroupItem value="Male" />
                                        </FormControl>
                                        <FormLabel className="font-normal">
                                            Male
                                        </FormLabel>
                                    </FormItem>
                                    <FormItem className="flex items-center space-x-3 space-y-0">
                                        <FormControl>
                                            <RadioGroupItem value="Other" />
                                        </FormControl>
                                        <FormLabel className="font-normal">
                                            Other
                                        </FormLabel>
                                    </FormItem>
                                </RadioGroup>
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />

                <div className="grid gap-4 md:grid-cols-2">
                    <FormField
                        control={form.control}
                        name="address_street"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Street Address</FormLabel>
                                <FormControl>
                                    <Input placeholder="123 Main St" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="address_city"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>City</FormLabel>
                                <FormControl>
                                    <Input placeholder="New York" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>

                <div className="space-y-4">
                    <h3 className="text-lg font-medium">Medical Information</h3>
                    <div className="grid gap-4 md:grid-cols-2">
                        <FormField
                            control={form.control}
                            name="skin_type"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Skin Type</FormLabel>
                                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                                        <FormControl>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Select skin type" />
                                            </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                            <SelectItem value="Normal">Normal</SelectItem>
                                            <SelectItem value="Dry">Dry</SelectItem>
                                            <SelectItem value="Oily">Oily</SelectItem>
                                            <SelectItem value="Combination">Combination</SelectItem>
                                            <SelectItem value="Sensitive">Sensitive</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="allergies"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Allergies (comma separated)</FormLabel>
                                    <FormControl>
                                        <Input placeholder="Peanuts, Penicillin" {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>
                    <FormField
                        control={form.control}
                        name="medical_history"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Medical History & Notes</FormLabel>
                                <FormControl>
                                    <Textarea
                                        placeholder="Any existing conditions or medical history..."
                                        className="resize-none"
                                        {...field}
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>

                <Button type="submit" disabled={loading}>
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {initialData ? "Update Patient" : "Save Patient"}
                </Button>
            </form>
        </Form>
    )
}
