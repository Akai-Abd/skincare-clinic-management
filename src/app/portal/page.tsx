import type { Metadata } from 'next'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Calendar, FileText, FlaskConical, Pill } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'

export const metadata: Metadata = { title: 'Patient Portal' }

export default function PatientPortalPage() {
    const tiles = [
        { icon: Calendar, title: 'My Appointments', desc: 'View upcoming visits, check-in status, and telehealth links.' },
        { icon: Pill, title: 'Prescriptions', desc: 'Download signed Rx PDFs and request refills.' },
        { icon: FlaskConical, title: 'Lab Reports', desc: 'Access reviewed lab and imaging reports securely.' },
        { icon: FileText, title: 'Invoices & Receipts', desc: 'Download GST / tax receipts and package balances.' },
    ]
    return (
        <div className="min-h-screen bg-background p-6">
            <div className="max-w-4xl mx-auto space-y-6">
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">{APP_BRAND.name} Patient Portal</h1>
                        <p className="text-sm text-muted-foreground">
                            Self-service access to appointments, prescriptions, labs, and invoices.
                        </p>
                    </div>
                    <Button variant="outline" asChild>
                        <Link href="/login">Clinic Staff Sign In</Link>
                    </Button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                    {tiles.map(t => {
                        const Icon = t.icon
                        return (
                            <Card key={t.title}>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2 text-base">
                                        <Icon className="w-4 h-4 text-teal-500" /> {t.title}
                                    </CardTitle>
                                    <CardDescription>{t.desc}</CardDescription>
                                </CardHeader>
                                <CardContent className="text-xs text-muted-foreground">
                                    Patient OTP/magic-link sign-in links via <code className="bg-muted px-1 rounded">patients.portal_user_id</code>.
                                </CardContent>
                            </Card>
                        )
                    })}
                </div>
            </div>
        </div>
    )
}
