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
import { ArrowLeft, Calendar, FileCheck2, FileText, FlaskConical, Loader2, LogOut, Mail, Pill, ShieldCheck } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'
import { formatCurrency } from '@/lib/utils'

interface PortalInvoiceItem {
    id: string
    description: string
    quantity: number
    unit_price: number
    total: number
}

interface PortalData {
    patients: { id: string; full_name: string; patient_code: string; email?: string }[]
    appointments: { id: string; appointment_date: string; appointment_time: string; type?: string; status: string }[]
    prescriptions: { id: string; created_at: string; diagnosis_summary?: string; verification_code?: string }[]
    orders: { id: string; panel_name: string; status: string; ordered_at: string }[]
    results: { id: string; summary?: string | null; abnormal_flag?: string | null; resulted_at: string; order_id: string }[]
    invoices: { id: string; invoice_number: string; total: number; status: string; currency?: string; created_at: string; invoice_items?: PortalInvoiceItem[] }[]
    consents: { id: string; title: string; form_type: string; status: string; signed_at?: string | null; created_at: string }[]
    certificates: { id: string; title: string; certificate_type: string; verification_code: string; valid_from?: string | null; valid_until?: string | null; issued_at: string }[]
}

const EMPTY_PORTAL_DATA: PortalData = {
    patients: [],
    appointments: [],
    prescriptions: [],
    orders: [],
    results: [],
    invoices: [],
    consents: [],
    certificates: [],
}

export function PatientPortalClient() {
    const supabase = createClient()
    const [checking, setChecking] = useState(true)
    const [userEmail, setUserEmail] = useState<string | null>(null)
    const [emailInput, setEmailInput] = useState('')
    const [sending, setSending] = useState(false)
    const [sent, setSent] = useState(false)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [data, setData] = useState<PortalData>(EMPTY_PORTAL_DATA)

    async function loadPortalData() {
        setLoadError(null)
        const linkRes = await supabase.rpc('link_patient_portal_user')
        if (linkRes.error) {
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'patient_portal_link_failed',
                    code: linkRes.error.code ?? null,
                }),
            )
            setLoadError('Could not link patient portal records. Please try again shortly.')
            toast.error('Could not sync patient portal access')
        }
        const [pRes, aRes, rxRes, oRes, resRes, iRes, cRes, certRes] = await Promise.all([
            supabase.from('patients').select('id, full_name, patient_code, email'),
            supabase.from('appointments').select('id, appointment_date, appointment_time, type, status').order('appointment_date', { ascending: false }).limit(20),
            supabase.from('prescriptions').select('id, created_at, diagnosis_summary, verification_code').order('created_at', { ascending: false }).limit(20),
            supabase.from('diagnostic_orders').select('id, panel_name, status, ordered_at').order('ordered_at', { ascending: false }).limit(20),
            supabase.from('diagnostic_results').select('id, order_id, summary, abnormal_flag, resulted_at').order('resulted_at', { ascending: false }).limit(20),
            supabase.from('invoices').select('id, invoice_number, total, status, currency, created_at, invoice_items(id, description, quantity, unit_price, total)').order('created_at', { ascending: false }).limit(20),
            supabase.from('consent_forms').select('id, title, form_type, status, signed_at, created_at').order('created_at', { ascending: false }).limit(20),
            supabase.from('medical_certificates').select('id, title, certificate_type, verification_code, valid_from, valid_until, issued_at').order('issued_at', { ascending: false }).limit(20),
        ])
        const errors = [pRes.error, aRes.error, rxRes.error, oRes.error, resRes.error, iRes.error, cRes.error, certRes.error].filter(Boolean)
        if (errors.length > 0) {
            setLoadError('Some records could not be loaded. Please refresh and try again.')
        }
        setData({
            patients: pRes.data ?? [],
            appointments: aRes.data ?? [],
            prescriptions: rxRes.data ?? [],
            orders: oRes.data ?? [],
            results: resRes.data ?? [],
            invoices: (iRes.data ?? []) as PortalData['invoices'],
            consents: cRes.data ?? [],
            certificates: certRes.data ?? [],
        })
    }

    useEffect(() => {
        supabase.auth.getUser().then(async ({ data: auth }) => {
            if (auth.user) {
                setUserEmail(auth.user.email ?? 'Patient')
                await loadPortalData()
            } else {
                setUserEmail(null)
                setData(EMPTY_PORTAL_DATA)
                setLoadError(null)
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
                toast.error('Could not send sign-in link. Please check your email and try again shortly.')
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
        setData(EMPTY_PORTAL_DATA)
        setLoadError(null)
        setSent(false)
        setEmailInput('')
    }

    if (checking) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin text-teal-500" />
            </div>
        )
    }

    const backHomeLink = (
        <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-teal-500/10 hover:text-teal-600 dark:hover:bg-white/5 dark:hover:text-teal-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
        >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Home
        </Link>
    )

    if (!userEmail) {
        return (
            <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 p-4">
                <div className="w-full max-w-md flex items-center">
                    {backHomeLink}
                </div>
                <Card className="w-full max-w-md">
                    <CardHeader className="text-center">
                        <Mail className="w-10 h-10 text-teal-500 mx-auto mb-2" />
                        <CardTitle>{APP_BRAND.name} Patient Portal</CardTitle>
                        <CardDescription>
                            Enter the email registered with your hospital to receive a passwordless sign-in link.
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
                                Are you a doctor or hospital staff? Sign in here
                            </Link>
                        </div>
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <div className="min-h-dvh bg-background px-3 py-5 sm:p-6">
            <div className="max-w-4xl mx-auto space-y-5 sm:space-y-6">
                <div>{backHomeLink}</div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{APP_BRAND.name} Patient Portal</h1>
                        <p className="text-sm text-muted-foreground break-all">Signed in as {userEmail}</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={handleLogout} className="w-full sm:w-auto">
                        <LogOut className="w-4 h-4 mr-2" /> Sign Out
                    </Button>
                </div>

                {loadError && (
                    <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-200">
                        {loadError}
                    </div>
                )}

                {data.patients.length === 0 ? (
                    <Card>
                        <CardContent className="py-8 text-center text-sm text-muted-foreground">
                            No patient records are linked to <strong>{userEmail}</strong> yet. Ask your hospital reception to add this email to your patient profile.
                        </CardContent>
                    </Card>
                ) : (
                    <Tabs defaultValue="appointments">
                        <TabsList className="w-full sm:w-fit justify-start">
                            <TabsTrigger value="appointments"><Calendar className="w-3.5 h-3.5 mr-1.5" /> Appointments ({data.appointments.length})</TabsTrigger>
                            <TabsTrigger value="prescriptions"><Pill className="w-3.5 h-3.5 mr-1.5" /> Prescriptions ({data.prescriptions.length})</TabsTrigger>
                            <TabsTrigger value="labs"><FlaskConical className="w-3.5 h-3.5 mr-1.5" /> Labs & Results ({data.orders.length + data.results.length})</TabsTrigger>
                            <TabsTrigger value="invoices"><FileText className="w-3.5 h-3.5 mr-1.5" /> Invoices ({data.invoices.length})</TabsTrigger>
                            <TabsTrigger value="consents"><ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Consents ({data.consents.length})</TabsTrigger>
                            <TabsTrigger value="certificates"><FileCheck2 className="w-3.5 h-3.5 mr-1.5" /> Certificates ({data.certificates.length})</TabsTrigger>
                        </TabsList>

                        <TabsContent value="appointments" className="mt-4 space-y-2">
                            {data.appointments.map(a => (
                                <Card key={a.id}>
                                    <CardContent className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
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
                                    <CardContent className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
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

                        <TabsContent value="labs" className="mt-4 space-y-3">
                            {data.results.length > 0 && (
                                <div className="space-y-2">
                                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Lab Results</p>
                                    {data.results.map(r => (
                                        <Card key={r.id}>
                                            <CardContent className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                                                <div>
                                                    <p className="font-medium">{r.summary || 'Diagnostic Result Available'}</p>
                                                    <p className="text-xs text-muted-foreground">Resulted {new Date(r.resulted_at).toLocaleDateString('en-IN')}</p>
                                                </div>
                                                <Badge variant={r.abnormal_flag === 'critical' ? 'destructive' : r.abnormal_flag && r.abnormal_flag !== 'normal' ? 'default' : 'outline'}>
                                                    {r.abnormal_flag || 'normal'}
                                                </Badge>
                                            </CardContent>
                                        </Card>
                                    ))}
                                </div>
                            )}
                            {data.orders.map(o => (
                                <Card key={o.id}>
                                    <CardContent className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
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
                                    <CardContent className="py-3 space-y-2 text-sm">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div>
                                                <p className="font-medium">Invoice #{inv.invoice_number}</p>
                                                <p className="text-xs text-muted-foreground">{formatCurrency(Number(inv.total || 0), inv.currency || 'INR')}</p>
                                            </div>
                                            <Badge variant={inv.status === 'paid' ? 'default' : 'outline'}>{inv.status}</Badge>
                                        </div>
                                        {inv.invoice_items && inv.invoice_items.length > 0 && (
                                            <div className="border-t pt-2 space-y-1 text-xs text-muted-foreground">
                                                {inv.invoice_items.map(item => (
                                                    <div key={item.id} className="flex justify-between gap-3">
                                                        <span className="min-w-0 break-words">{item.description} × {item.quantity}</span>
                                                        <span className="shrink-0">{formatCurrency(Number(item.total || 0), inv.currency || 'INR')}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </CardContent>
                                </Card>
                            ))}
                        </TabsContent>

                        <TabsContent value="consents" className="mt-4 space-y-2">
                            {data.consents.map(c => (
                                <Card key={c.id}>
                                    <CardContent className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                                        <div>
                                            <p className="font-medium">{c.title}</p>
                                            <p className="text-xs text-muted-foreground capitalize">
                                                {c.form_type} • {c.signed_at ? `Signed ${new Date(c.signed_at).toLocaleDateString('en-IN')}` : new Date(c.created_at).toLocaleDateString('en-IN')}
                                            </p>
                                        </div>
                                        <Badge variant={c.status === 'signed' ? 'default' : 'outline'}>{c.status}</Badge>
                                    </CardContent>
                                </Card>
                            ))}
                        </TabsContent>

                        <TabsContent value="certificates" className="mt-4 space-y-2">
                            {data.certificates.map(cert => (
                                <Card key={cert.id}>
                                    <CardContent className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                                        <div>
                                            <p className="font-medium">{cert.title}</p>
                                            <p className="text-xs text-muted-foreground capitalize">
                                                {cert.certificate_type.replace('_', ' ')} • Code: <span className="font-mono">{cert.verification_code}</span>
                                            </p>
                                            {(cert.valid_from || cert.valid_until) && (
                                                <p className="text-xs text-muted-foreground">
                                                    Valid: {cert.valid_from || '—'} to {cert.valid_until || '—'}
                                                </p>
                                            )}
                                        </div>
                                        <Badge variant="outline">Issued</Badge>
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
