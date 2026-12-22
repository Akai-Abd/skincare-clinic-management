'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'sonner'
import { Calendar, FileText, FlaskConical, Loader2, LogOut, Mail, Pill } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'
import { formatCurrency } from '@/lib/utils'

interface PortalData {
    patients: { id: string; full_name: string; patient_code: string; email?: string }[]
    appointments: { id: string; appointment_date: string; appointment_time: string; type?: string; status: string }[]
    prescriptions: { id: string; created_at: string; diagnosis_summary?: string; verification_code?: string }[]
    orders: { id: string; panel_name: string; status: string; ordered_at: string }[]
    invoices: { id: string; invoice_number: string; total: number; status: string; currency?: string; created_at: string }[]
}

export function PatientPortalClient() {
    const supabase = createClient()
    const [checking, setChecking] = useState(true)
    const [userEmail, setUserEmail] = useState<string | null>(null)
    const [emailInput, setEmailInput] = useState('')
    const [sending, setSending] = useState(false)
    const [sent, setSent] = useState(false)
    const [data, setData] = useState<PortalData>({
        patients: [],
        appointments: [],
        prescriptions: [],
        orders: [],
        invoices: [],
    })

    async function loadPortalData() {
        await supabase.rpc('link_patient_portal_user')
        const [pRes, aRes, rxRes, oRes, iRes] = await Promise.all([
            supabase.from('patients').select('id, full_name, patient_code, email'),
            supabase.from('appointments').select('id, appointment_date, appointment_time, type, status').order('appointment_date', { ascending: false }).limit(20),
            supabase.from('prescriptions').select('id, created_at, diagnosis_summary, verification_code').order('created_at', { ascending: false }).limit(20),
            supabase.from('diagnostic_orders').select('id, panel_name, status, ordered_at').order('ordered_at', { ascending: false }).limit(20),
            supabase.from('invoices').select('id, invoice_number, total, status, currency, created_at').order('created_at', { ascending: false }).limit(20),
        ])
        setData({
            patients: pRes.data ?? [],
            appointments: aRes.data ?? [],
            prescriptions: rxRes.data ?? [],
            orders: oRes.data ?? [],
            invoices: iRes.data ?? [],
        })
    }

    useEffect(() => {
        supabase.auth.getUser().then(async ({ data: auth }) => {
            if (auth.user) {
                setUserEmail(auth.user.email ?? 'Patient')
                await loadPortalData()
            }
            setChecking(false)
        })
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    async function handleSendMagicLink(e: React.FormEvent) {
        e.preventDefault()
        setSending(true)
        try {
            const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/auth/callback?next=/portal` : undefined
            const { error } = await supabase.auth.signInWithOtp({
                email: emailInput.trim(),
                options: { emailRedirectTo: redirectTo },
            })
            if (error) {
                toast.error(error.message)
                return
            }
            setSent(true)
            toast.success('Magic sign-in link sent to your email!')
        } finally {
            setSending(false)
        }
    }

    async function handleLogout() {
        await supabase.auth.signOut()
        setUserEmail(null)
    }

    if (checking) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin text-teal-500" />
            </div>
        )
    }

    if (!userEmail) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center p-4">
                <Card className="w-full max-w-md">
                    <CardHeader className="text-center">
                        <Mail className="w-10 h-10 text-teal-500 mx-auto mb-2" />
                        <CardTitle>{APP_BRAND.name} Patient Portal</CardTitle>
                        <CardDescription>
                            Enter the email registered with your clinic to receive a passwordless sign-in link.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {sent ? (
                            <div className="text-center text-sm space-y-2 py-4">
                                <p className="font-medium text-emerald-500">Check your inbox!</p>
                                <p className="text-muted-foreground">
                                    We sent a secure sign-in link to <strong>{emailInput}</strong>.
                                </p>
                            </div>
                        ) : (
                            <form onSubmit={handleSendMagicLink} className="space-y-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="portal-email">Email Address</Label>
                                    <Input
                                        id="portal-email"
                                        type="email"
                                        required
                                        placeholder="you@example.com"
                                        value={emailInput}
                                        onChange={e => setEmailInput(e.target.value)}
                                    />
                                </div>
                                <Button type="submit" className="w-full" disabled={sending}>
                                    {sending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                                    Send Magic Sign-In Link
                                </Button>
                            </form>
                        )}
                        <div className="text-center pt-2">
                            <Link href="/login" className="text-xs text-muted-foreground hover:text-foreground underline">
                                Are you a doctor or clinic staff? Sign in here
                            </Link>
                        </div>
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-background p-6">
            <div className="max-w-4xl mx-auto space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">{APP_BRAND.name} Patient Portal</h1>
                        <p className="text-sm text-muted-foreground">Signed in as {userEmail}</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={handleLogout}>
                        <LogOut className="w-4 h-4 mr-2" /> Sign Out
                    </Button>
                </div>

                {data.patients.length === 0 ? (
                    <Card>
                        <CardContent className="py-8 text-center text-sm text-muted-foreground">
                            No patient records are linked to <strong>{userEmail}</strong> yet. Ask your clinic reception to add this email to your patient profile.
                        </CardContent>
                    </Card>
                ) : (
                    <Tabs defaultValue="appointments">
                        <TabsList>
                            <TabsTrigger value="appointments"><Calendar className="w-3.5 h-3.5 mr-1.5" /> Appointments ({data.appointments.length})</TabsTrigger>
                            <TabsTrigger value="prescriptions"><Pill className="w-3.5 h-3.5 mr-1.5" /> Prescriptions ({data.prescriptions.length})</TabsTrigger>
                            <TabsTrigger value="labs"><FlaskConical className="w-3.5 h-3.5 mr-1.5" /> Labs ({data.orders.length})</TabsTrigger>
                            <TabsTrigger value="invoices"><FileText className="w-3.5 h-3.5 mr-1.5" /> Invoices ({data.invoices.length})</TabsTrigger>
                        </TabsList>

                        <TabsContent value="appointments" className="mt-4 space-y-2">
                            {data.appointments.map(a => (
                                <Card key={a.id}>
                                    <CardContent className="py-3 flex items-center justify-between text-sm">
                                        <div>
                                            <p className="font-medium">{a.type || 'Consultation'}</p>
                                            <p className="text-xs text-muted-foreground">{a.appointment_date} at {String(a.appointment_time).slice(0, 5)}</p>
                                        </div>
                                        <Badge variant="outline">{a.status}</Badge>
                                    </CardContent>
                                </Card>
                            ))}
                        </TabsContent>

                        <TabsContent value="prescriptions" className="mt-4 space-y-2">
                            {data.prescriptions.map(rx => (
                                <Card key={rx.id}>
                                    <CardContent className="py-3 flex items-center justify-between text-sm">
                                        <div>
                                            <p className="font-medium">{rx.diagnosis_summary || 'Signed Prescription'}</p>
                                            <p className="text-xs text-muted-foreground">Issued {new Date(rx.created_at).toLocaleDateString('en-IN')}</p>
                                        </div>
                                        {rx.verification_code && (
                                            <Button size="sm" variant="outline" asChild>
                                                <Link href={`/rx/verify/${rx.verification_code}`}>Verify {rx.verification_code}</Link>
                                            </Button>
                                        )}
                                    </CardContent>
                                </Card>
                            ))}
                        </TabsContent>

                        <TabsContent value="labs" className="mt-4 space-y-2">
                            {data.orders.map(o => (
                                <Card key={o.id}>
                                    <CardContent className="py-3 flex items-center justify-between text-sm">
                                        <div>
                                            <p className="font-medium">{o.panel_name}</p>
                                            <p className="text-xs text-muted-foreground">{new Date(o.ordered_at).toLocaleDateString('en-IN')}</p>
                                        </div>
                                        <Badge variant="secondary">{o.status}</Badge>
                                    </CardContent>
                                </Card>
                            ))}
                        </TabsContent>

                        <TabsContent value="invoices" className="mt-4 space-y-2">
                            {data.invoices.map(inv => (
                                <Card key={inv.id}>
                                    <CardContent className="py-3 flex items-center justify-between text-sm">
                                        <div>
                                            <p className="font-medium">Invoice #{inv.invoice_number}</p>
                                            <p className="text-xs text-muted-foreground">{formatCurrency(Number(inv.total || 0), inv.currency || 'INR')}</p>
                                        </div>
                                        <Badge variant={inv.status === 'paid' ? 'default' : 'outline'}>{inv.status}</Badge>
                                    </CardContent>
                                </Card>
                            ))}
                        </TabsContent>
                    </Tabs>
                )}
            </div>
        </div>
    )
}
