"use client"

import { useState, useEffect } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import {
    Form,
    FormControl,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import Link from "next/link"
import { CreditCard, Loader2, Save, Upload } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { uploadClinicLogo } from "@/actions/storage"
import { getActiveClinicSettings, updateClinicSettings } from "@/actions/clinic"
import { PrintPreview } from "@/components/settings/PrintPreview"
import { CustomFormsBuilder } from "@/components/settings/CustomFormsBuilder"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { SecuritySettings } from "./security-form"

const profileSchema = z.object({
    full_name: z.string().min(2, "Name required"),
    specialization: z.string().min(2, "Specialization required"),
    clinic_name: z.string().optional(),
    clinic_address: z.string().optional(),
    phone: z.string().optional(),
    clinic_logo_url: z.string().optional(),
    print_settings: z.object({
        headerText: z.string().optional(),
        footerText: z.string().optional(),
        showLogo: z.boolean().optional(),
        primaryColor: z.string().optional(),
    }).optional()
})

export default function SettingsPage() {
    const [loading, setLoading] = useState(false)
    const [fetching, setFetching] = useState(true)
    const [uploading, setUploading] = useState(false)
    const supabase = createClient()
    const [user, setUser] = useState<string | null>(null)
    const [canManageClinic, setCanManageClinic] = useState(false)

    const form = useForm<z.infer<typeof profileSchema>>({
        resolver: zodResolver(profileSchema),
        defaultValues: {
            full_name: "",
            specialization: "",
            clinic_name: "",
            clinic_address: "",
            phone: "",
            clinic_logo_url: "",
            print_settings: {
                headerText: "",
                footerText: "",
                showLogo: true,
                primaryColor: "#0f172a"
            }
        },
        mode: "onChange",
        shouldUnregister: false,
    })

    // Watch values for live preview
    const watchedSettings = form.watch("print_settings")
    const watchedLogo = form.watch("clinic_logo_url")
    const watchedClinicName = form.watch("clinic_name")
    const watchedClinicAddress = form.watch("clinic_address")
    const watchedDoctorName = form.watch("full_name")

    useEffect(() => {
        const fetchProfile = async () => {
            const { data: { user } } = await supabase.auth.getUser()

            if (!user) {
                setFetching(false)
                return
            }
            const userId = user.id
            setUser(userId)

            const [{ data }, clinicSettings] = await Promise.all([
                supabase.from('doctors').select('*').eq('id', userId).maybeSingle(),
                getActiveClinicSettings(),
            ])

            const managedClinic = clinicSettings.ok ? clinicSettings.clinic : null
            setCanManageClinic(clinicSettings.ok)

            const printSettings = (managedClinic?.print_settings ?? data?.print_settings ?? {}) as {
                headerText?: string
                footerText?: string
                showLogo?: boolean
                primaryColor?: string
            }

            form.reset({
                full_name: data?.full_name || "",
                specialization: data?.specialization || "",
                clinic_name: managedClinic?.name || data?.clinic_name || "",
                clinic_address: managedClinic?.address || data?.clinic_address || "",
                phone: managedClinic?.phone || data?.phone || "",
                clinic_logo_url: managedClinic?.logo_url || data?.clinic_logo_url || "",
                print_settings: {
                    headerText: printSettings.headerText ?? "",
                    footerText: printSettings.footerText ?? "",
                    showLogo: printSettings.showLogo ?? true,
                    primaryColor: printSettings.primaryColor ?? "#0f172a",
                }
            })
            setFetching(false)
        }
        fetchProfile()
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [form])

    async function onLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
        if (!e.target.files || e.target.files.length === 0) return
        setUploading(true)

        const formData = new FormData()
        formData.append('file', e.target.files[0])

        const res = await uploadClinicLogo(formData)

        if (res.error) {
            toast.error(res.error)
        } else if (res.publicUrl) {
            form.setValue('clinic_logo_url', res.publicUrl, { shouldDirty: true })
            toast.success("Logo uploaded successfully")
        }
        setUploading(false)
    }

    async function onSubmit(values: z.infer<typeof profileSchema>) {
        if (!user) {
            toast.error("Please sign in again to save settings")
            return
        }
        if (canManageClinic) {
            if (!values.clinic_name || values.clinic_name.trim().length < 2) {
                form.setError("clinic_name", { message: "Hospital Name required" })
                return
            }
            if (!values.clinic_address || values.clinic_address.trim().length < 5) {
                form.setError("clinic_address", { message: "Address required" })
                return
            }
        }
        setLoading(true)
        try {
            const doctorPayload: Record<string, unknown> = {
                id: user,
                full_name: values.full_name,
                specialization: values.specialization,
                updated_at: new Date().toISOString(),
            }
            if (canManageClinic) {
                doctorPayload.clinic_name = values.clinic_name
                doctorPayload.clinic_address = values.clinic_address
                doctorPayload.phone = values.phone
                doctorPayload.clinic_logo_url = values.clinic_logo_url
                doctorPayload.print_settings = values.print_settings
            }

            const { error } = await supabase.from('doctors').upsert(doctorPayload)

            if (error) {
                console.error("Supabase upsert error:", error)
                toast.error("Failed to update profile settings")
                return
            }

            if (canManageClinic) {
                const clinicRes = await updateClinicSettings({
                    name: values.clinic_name?.trim() || undefined,
                    address: values.clinic_address?.trim() || undefined,
                    phone: values.phone || undefined,
                    logo_url: values.clinic_logo_url || null,
                    print_settings: values.print_settings as Record<string, unknown> | undefined,
                })

                if (!clinicRes.success) {
                    toast.warning(clinicRes.error || "Doctor profile saved, but hospital settings could not be updated")
                    return
                }
            }

            toast.success("Settings updated")
        } catch (error) {
            toast.error("Failed to update settings")
            console.error(error)
        } finally {
            setLoading(false)
        }
    }

    if (fetching) {
        return <div className="flex h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>
    }

    return (
        <div className="space-y-6 max-w-6xl">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Settings</h1>
                    <p className="text-sm text-muted-foreground">Manage your profile, hospital branding, and print layouts.</p>
                </div>
                <Button onClick={form.handleSubmit(onSubmit)} disabled={loading} size="lg" className="w-full sm:w-auto">
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    <Save className="mr-2 h-4 w-4" /> Save All Settings
                </Button>
            </div>

            <Tabs defaultValue="general" className="w-full">
                <TabsList className="flex flex-wrap h-auto justify-start">
                    <TabsTrigger value="general">General & Hospital</TabsTrigger>
                    <TabsTrigger value="printing">Printing & Branding</TabsTrigger>
                    <TabsTrigger value="custom-forms">Custom Forms</TabsTrigger>
                    <TabsTrigger value="security">Security</TabsTrigger>
                </TabsList>

                <TabsContent value="general" className="space-y-6 mt-6">
                    <Form {...form}>
                        <form id="profile-form" onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                            <div className="rounded-lg border p-4 sm:p-6 bg-card">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                                    <FormField
                                        control={form.control}
                                        name="full_name"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Full Name</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="Dr. Jane Doe" {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="specialization"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Specialization</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="General Physician, Dentist, Cardiologist..." {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                </div>

                                <div className="space-y-4 mt-6">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="text-lg font-medium">Hospital Information</h3>
                                        {!canManageClinic && (
                                            <span className="text-xs text-muted-foreground">Read-only (managed by hospital owner/admin)</span>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-1 gap-6">
                                        <FormField
                                            control={form.control}
                                            name="clinic_name"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel>Hospital Name</FormLabel>
                                                    <FormControl>
                                                        <Input disabled={!canManageClinic} placeholder="Doctor's Pro Hospital" {...field} />
                                                    </FormControl>
                                                    <FormMessage />
                                                </FormItem>
                                            )}
                                        />
                                        <FormField
                                            control={form.control}
                                            name="clinic_address"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel>Address</FormLabel>
                                                    <FormControl>
                                                        <Textarea disabled={!canManageClinic} placeholder="123 Hospital St, City, PIN" {...field} />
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
                                                    <FormLabel>Contact Phone</FormLabel>
                                                    <FormControl>
                                                        <Input disabled={!canManageClinic} placeholder="+1 234 567 890" {...field} />
                                                    </FormControl>
                                                    <FormMessage />
                                                </FormItem>
                                            )}
                                        />
                                    </div>
                                </div>
                            </div>
                        </form>
                    </Form>

                    {canManageClinic && (
                        <div className="rounded-lg border p-4 sm:p-6 bg-card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="space-y-1">
                                <h3 className="text-lg font-medium flex items-center gap-2">
                                    <CreditCard className="h-5 w-5" />
                                    Subscription & Licensing
                                </h3>
                                <p className="text-sm text-muted-foreground">
                                    View your plan status, Subscription ID, UPI payment instructions, UTR submissions, and signed license activation.
                                </p>
                            </div>
                            <Button variant="outline" asChild className="w-full sm:w-auto shrink-0">
                                <Link href="/settings/subscription">Manage Subscription</Link>
                            </Button>
                        </div>
                    )}
                </TabsContent>

                <TabsContent value="printing" className="space-y-6 mt-6">
                    <Form {...form}>
                        <div className="space-y-6">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                                <div className="space-y-6">
                                    <div className="rounded-lg border p-4 sm:p-6 bg-card space-y-4">
                                        <h3 className="text-lg font-medium">Logo & Branding</h3>

                                        <FormItem>
                                            <FormLabel>Hospital Logo</FormLabel>
                                            <div className="flex items-center gap-4">
                                                {watchedLogo && (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img src={watchedLogo} alt="Logo" className="w-16 h-16 object-contain border rounded-md" />
                                                )}
                                                <FormControl>
                                                    <div className="relative">
                                                        <Input
                                                            type="file"
                                                            accept="image/*"
                                                            onChange={onLogoUpload}
                                                            disabled={uploading || !canManageClinic}
                                                            className="hidden"
                                                            id="logo-upload"
                                                        />
                                                        <Button type="button" variant="outline" disabled={uploading || !canManageClinic} asChild>
                                                            <label htmlFor="logo-upload" className="cursor-pointer">
                                                                {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                                                                {watchedLogo ? 'Change Logo' : 'Upload Logo'}
                                                            </label>
                                                        </Button>
                                                    </div>
                                                </FormControl>
                                            </div>
                                        </FormItem>

                                        <FormField
                                            control={form.control}
                                            name="print_settings.primaryColor"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel>Brand Color</FormLabel>
                                                    <div className="flex gap-2 items-center">
                                                        <FormControl>
                                                            <Input type="color" disabled={!canManageClinic} {...field} className="w-20 h-10 p-1" />
                                                        </FormControl>
                                                        <span className="text-sm text-gray-500">{field.value}</span>
                                                    </div>
                                                </FormItem>
                                            )}
                                        />
                                    </div>

                                    <div className="rounded-lg border p-4 sm:p-6 bg-card space-y-4">
                                        <h3 className="text-lg font-medium">Print Configuration</h3>
                                        <FormField
                                            control={form.control}
                                            name="print_settings.showLogo"
                                            render={({ field }) => (
                                                <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                                                    <div className="space-y-0.5">
                                                        <FormLabel>Show Logo on Print</FormLabel>
                                                        <FormDescription>
                                                            Include the hospital logo on prescriptions and invoices.
                                                        </FormDescription>
                                                    </div>
                                                    <FormControl>
                                                        <Switch
                                                            disabled={!canManageClinic}
                                                            checked={field.value}
                                                            onCheckedChange={field.onChange}
                                                        />
                                                    </FormControl>
                                                </FormItem>
                                            )}
                                        />
                                        <FormField
                                            control={form.control}
                                            name="print_settings.headerText"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel>Custom Header Text (Optional)</FormLabel>
                                                    <FormControl>
                                                        <Input disabled={!canManageClinic} placeholder="e.g. contact@hospital.com" {...field} />
                                                    </FormControl>
                                                    <FormMessage />
                                                </FormItem>
                                            )}
                                        />
                                        <FormField
                                            control={form.control}
                                            name="print_settings.footerText"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel>Custom Footer Text</FormLabel>
                                                    <FormControl>
                                                        <Textarea disabled={!canManageClinic} placeholder="e.g. Consult valid for 7 days" {...field} />
                                                    </FormControl>
                                                    <FormMessage />
                                                </FormItem>
                                            )}
                                        />
                                    </div>
                                </div>

                                {/* Live Preview Column */}
                                <div className="space-y-4">
                                    <h3 className="text-lg font-medium">Live Preview</h3>
                                    <div className="sticky top-6">
                                        <div className="border rounded-lg shadow-sm overflow-hidden bg-gray-50/50 max-w-sm mx-auto">
                                            <PrintPreview
                                                settings={watchedSettings as Parameters<typeof PrintPreview>[0]['settings']}
                                                logoUrl={watchedLogo}
                                                clinicName={watchedClinicName}
                                                clinicAddress={watchedClinicAddress}
                                                doctorName={watchedDoctorName}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </Form>
                </TabsContent>

                <TabsContent value="custom-forms" className="mt-6">
                    <CustomFormsBuilder />
                </TabsContent>

                <TabsContent value="security" className="mt-6">
                    <SecuritySettings />
                </TabsContent>
            </Tabs>
        </div>
    )
}
