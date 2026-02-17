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
import { Loader2, Save, Upload } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { uploadClinicLogo } from "@/actions/storage"
import { PrintPreview } from "@/components/settings/PrintPreview"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { SecuritySettings } from "./security-form"

const profileSchema = z.object({
    full_name: z.string().min(2, "Name required"),
    specialization: z.string().min(2, "Specialization required"),
    clinic_name: z.string().min(2, "Clinic Name required"),
    clinic_address: z.string().min(5, "Address required"),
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
    const [user, setUser] = useState<any>(null)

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

            // Use authenticated user ID or fallback to the specific DB record ID for testing
            const userId = user?.id || 'da73b47c-1f53-4cf4-9cdc-d687bbdfa761'
            setUser(userId)

            const { data } = await supabase.from('doctors').select('*').eq('id', userId).single()

            if (data) {
                form.reset({
                    full_name: data.full_name || "",
                    specialization: data.specialization || "",
                    clinic_name: data.clinic_name || "",
                    clinic_address: data.clinic_address || "",
                    phone: data.phone || "",
                    clinic_logo_url: data.clinic_logo_url || "",
                    print_settings: data.print_settings || {
                        headerText: "",
                        footerText: "",
                        showLogo: true,
                        primaryColor: "#0f172a"
                    }
                })
            }
            setFetching(false)
        }
        fetchProfile()
    }, [supabase, form])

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
        setLoading(true)
        try {
            const { error } = await supabase.from('doctors').upsert({
                id: user,
                updated_at: new Date().toISOString(),
                ...values
            })

            if (error) {
                console.error("Supabase upsert error:", error)
                toast.error(error.message)
                return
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
        <div className="space-y-6 max-w-6xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
                    <p className="text-muted-foreground">Manage your profile, clinic branding, and print layouts.</p>
                </div>
                <Button onClick={form.handleSubmit(onSubmit)} disabled={loading} size="lg">
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    <Save className="mr-2 h-4 w-4" /> Save All Settings
                </Button>
            </div>

            <Tabs defaultValue="general" className="w-full">
                <TabsList>
                    <TabsTrigger value="general">General & Clinic</TabsTrigger>
                    <TabsTrigger value="printing">Printing & Branding</TabsTrigger>
                    <TabsTrigger value="security">Security</TabsTrigger>
                </TabsList>

                <TabsContent value="general" className="space-y-6 mt-6">
                    <Form {...form}>
                        <form id="profile-form" onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                            <div className="rounded-lg border p-6 bg-card">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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
                                                    <Input placeholder="Dermatologist" {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                </div>

                                <div className="space-y-4 mt-6">
                                    <h3 className="text-lg font-medium">Clinic Information</h3>
                                    <div className="grid grid-cols-1 gap-6">
                                        <FormField
                                            control={form.control}
                                            name="clinic_name"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel>Clinic Name</FormLabel>
                                                    <FormControl>
                                                        <Input placeholder="DermaCare Clinic" {...field} />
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
                                                        <Textarea placeholder="123 Skin St..." {...field} />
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
                                                        <Input placeholder="+1 234 567 890" {...field} />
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
                </TabsContent>

                <TabsContent value="printing" className="space-y-6 mt-6">
                    <Form {...form}>
                        {/* We need to use the SAME form ID so the button works for this tab too, 
                             BUT we can't have duplicate IDs in DOM if both tabs rendered? 
                             Actually Radix Tabs unmounts content by default usually, but let's check. 
                             Better approach: Wrap the TabsContent inside the ONE form? 
                             
                             Wait, if I wrap TabsContent in form, I can't wrap Security.
                             
                             Strategy: The form should wrap General and Printing content, but NOT Security.
                             However, visual layout requires Tabs -> TabsList -> TabsContent.
                             
                             If I put <form> inside TabsContent, the submit button outside won't observe fields in other tabs if they aren't mounted/rendered.
                             
                             If profile schema covers General + Printing, they are one data unit.
                             The button is global.
                             
                             Solution: 
                             The <Form> and <form> should wrap the TABS, but exclude Security content? No, structure is rigid.
                             
                             Actually, the standard logical fix is:
                             The "Save All Settings" button ONLY saves General + Printing (the profileSchema).
                             Security has its own "Change Password" button inside it.
                             
                             So, I should wrap the TABS in the Form Provider, but the <form> tag itself...
                             
                             If I move <form> to be inside TabsContent for General, then switching to Printing disables the form? 
                             No, `react-hook-form` state is preserved if the FormProvider is high up.
                             
                             Let's keep FormProvider high up (wrapping Tabs).
                             But where to put the `<form>` tag?
                             If I put it around Tabs, it wraps Security form -> ERROR.
                             
                             If I put `<form>` inside `TabsContent value="general"`, and another `<form>` inside `TabsContent value="printing"` linked to same `onSubmit`?
                             That works for submission, but they are technically separate HTML forms. 
                             Wait, separating them might mean `onSubmit` only grabs fields from the *active* form element?
                             No, `handleSubmit` grabs values from the `form` store (state), not the DOM.
                             So as long as inputs are registered to the `form` store (via `control`), it doesn't matter if they are in the DOM or not (unless unregister logic is on).
                             `shouldUnregister: false` is set.
                             
                             So:
                             1. FormProvider wraps the Tabs (or the whole page div).
                             2. "Save" button is outside.
                             3. We don't necessarily need a `<form>` tag for `handleSubmit` to work if we just call it? 
                                No, visual "Enter" key submission requires a form.
                                But the user clicks the button.
                                
                             If I use `onClick={form.handleSubmit(onSubmit)}` on the button, I don't need a `<form>` tag wrapping everything!
                             I just need `<form>` tags for accessibility/semantics maybe?
                             
                             Actually, removing the global `<form>` tag and just making the button trigger `form.handleSubmit(onSubmit)` is the cleanest way to avoid nesting issues with Security form.
                             
                             Let's do that.
                             - Remove global `<form>`.
                             - Use `div` interactions or individual `<form>` where purely semantic.
                             - But wait, `SecuritySettings` *does* use a form.
                             
                             For General/Printing, I will NOT use a `<form>` tag wrapping them. I'll just rely on `FormProvider` and the custom Save button.
                             BUT, typical Inputs expect to be in a form? No, they just need `name` and `control`.
                             
                             Let's verify.
                             */
                        }

                        {/* 
                          Actually, using `form="profile-form"` requires a `<form id="profile-form">` to exist.
                          If I put `<form id="profile-form">` inside General, and another inside Printing?
                          Duplicate IDs is invalid HTML.
                          
                          Alternatives:
                          1. "Save All" button has `onClick={form.handleSubmit(onSubmit)}`.
                             - Remove `<form>` wrapper entirely for Profile stuff.
                             - Verify `SecuritySettings` works fine (it has its own form).
                             
                          This is the robust solution.
                        */}
                        <div className="space-y-6">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                                <div className="space-y-6">
                                    <div className="rounded-lg border p-6 bg-card space-y-4">
                                        <h3 className="text-lg font-medium">Logo & Branding</h3>

                                        <FormItem>
                                            <FormLabel>Clinic Logo</FormLabel>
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
                                                            disabled={uploading}
                                                            className="hidden"
                                                            id="logo-upload"
                                                        />
                                                        <Button type="button" variant="outline" disabled={uploading} asChild>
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
                                                            <Input type="color" {...field} className="w-20 h-10 p-1" />
                                                        </FormControl>
                                                        <span className="text-sm text-gray-500">{field.value}</span>
                                                    </div>
                                                </FormItem>
                                            )}
                                        />
                                    </div>

                                    <div className="rounded-lg border p-6 bg-card space-y-4">
                                        <h3 className="text-lg font-medium">Print Configuration</h3>
                                        <FormField
                                            control={form.control}
                                            name="print_settings.showLogo"
                                            render={({ field }) => (
                                                <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                                                    <div className="space-y-0.5">
                                                        <FormLabel>Show Logo on Print</FormLabel>
                                                        <FormDescription>
                                                            Include the clinic logo on prescriptions and invoices.
                                                        </FormDescription>
                                                    </div>
                                                    <FormControl>
                                                        <Switch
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
                                                        <Input placeholder="e.g. skin@care.com" {...field} />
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
                                                        <Textarea placeholder="e.g. Consult valid for 7 days" {...field} />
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
                                                settings={watchedSettings as any}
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

                <TabsContent value="security" className="mt-6">
                    <SecuritySettings />
                </TabsContent>
            </Tabs>
        </div>
    )
}
