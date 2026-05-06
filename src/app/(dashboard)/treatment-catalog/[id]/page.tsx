'use client'

import { useState, useEffect } from 'react'
import { useRouter, useParams } from 'next/navigation'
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
import { ArrowLeft, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { createClient } from '@/lib/supabase/client'
import Link from 'next/link'

const catalogSchema = z.object({
    name: z.string().min(2, "Treatment name is required"),
    category: z.string().optional(),
    default_cost: z.string().optional(),
    duration_minutes: z.string().optional(),
    description: z.string().optional(),
})

export default function EditTreatmentCatalogPage() {
    const router = useRouter()
    const params = useParams()
    const id = params.id as string
    const [loading, setLoading] = useState(false)
    const [pageLoading, setPageLoading] = useState(true)
    const supabase = createClient()

    const form = useForm<z.infer<typeof catalogSchema>>({
        resolver: zodResolver(catalogSchema),
        defaultValues: {
            name: "",
            category: "",
            default_cost: "",
            duration_minutes: "",
            description: "",
        },
    })

    useEffect(() => {
        const fetchData = async () => {
            const { data } = await supabase.from('treatment_catalog').select('*').eq('id', id).single()
            if (data) {
                form.reset({
                    name: data.name || "",
                    category: data.category || "",
                    default_cost: data.default_cost?.toString() || "",
                    duration_minutes: data.duration_minutes?.toString() || "",
                    description: data.description || "",
                })
            }
            setPageLoading(false)
        }
        fetchData()
    }, [id, supabase, form])

    async function onSubmit(values: z.infer<typeof catalogSchema>) {
        setLoading(true)
        try {
            const { error } = await supabase.from('treatment_catalog').update({
                name: values.name,
                category: values.category,
                default_cost: values.default_cost ? parseFloat(values.default_cost) : null,
                duration_minutes: values.duration_minutes ? parseInt(values.duration_minutes) : null,
                description: values.description,
            }).eq('id', id)

            if (error) {
                toast.error(error.message)
                return
            }

            toast.success("Treatment catalog updated")
            router.push('/treatment-catalog')
            router.refresh()
        } catch (error) {
            toast.error("Failed to update treatment")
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
                    <Link href="/treatment-catalog"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Edit Treatment</h1>
                    <p className="text-muted-foreground">Update this catalog entry.</p>
                </div>
            </div>

            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
                    <div className="grid gap-4 md:grid-cols-2">
                        <FormField
                            control={form.control}
                            name="name"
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
                        <FormField
                            control={form.control}
                            name="category"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Category</FormLabel>
                                    <Select onValueChange={field.onChange} value={field.value}>
                                        <FormControl>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Select category" />
                                            </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                            <SelectItem value="Facial">Facial</SelectItem>
                                            <SelectItem value="Laser">Laser</SelectItem>
                                            <SelectItem value="Chemical Peel">Chemical Peel</SelectItem>
                                            <SelectItem value="Microneedling">Microneedling</SelectItem>
                                            <SelectItem value="Hair Treatment">Hair Treatment</SelectItem>
                                            <SelectItem value="PRP">PRP</SelectItem>
                                            <SelectItem value="Injection">Injection</SelectItem>
                                            <SelectItem value="Other">Other</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                        <FormField
                            control={form.control}
                            name="default_cost"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Default Cost (₹)</FormLabel>
                                    <FormControl>
                                        <Input type="number" placeholder="0" {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="duration_minutes"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Duration (minutes)</FormLabel>
                                    <FormControl>
                                        <Input type="number" placeholder="30" {...field} />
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
                                <FormLabel>Description</FormLabel>
                                <FormControl>
                                    <Textarea
                                        placeholder="Treatment details, procedure steps..."
                                        className="resize-none h-24"
                                        {...field}
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />

                    <Button type="submit" disabled={loading}>
                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Update Treatment
                    </Button>
                </form>
            </Form>
        </div>
    )
}
