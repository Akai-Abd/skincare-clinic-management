'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { SignaturePad } from '@/components/consent-forms/SignaturePad'
import {
    getPublicConsentByToken,
    submitPublicConsentSignature,
} from '@/actions/public-flows'
import { toast } from 'sonner'
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'

export default function PublicConsentSignPage() {
    const params = useParams<{ token: string }>()
    const token = String(params.token || '')

    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [formInfo, setFormInfo] = useState<{
        title?: string
        content?: string
        form_type?: string
        clinic_name?: string
        expires_at?: string
    } | null>(null)

    const [signedByName, setSignedByName] = useState('')
    const [signatureData, setSignatureData] = useState<string>('')
    const [submitting, setSubmitting] = useState(false)
    const [done, setDone] = useState(false)

    useEffect(() => {
        if (!token) return
        let cancelled = false
        getPublicConsentByToken(token)
            .then(res => {
                if (cancelled) return
                if (!res.valid) {
                    setLoadError(res.error || 'Signing link is invalid')
                } else {
                    setFormInfo(res)
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [token])

    async function handleSubmit() {
        if (!signedByName.trim() || !signatureData) {
            toast.error('Please enter your full name and click "Apply Signature"')
            return
        }
        setSubmitting(true)
        try {
            const res = await submitPublicConsentSignature({
                token,
                signed_by_name: signedByName,
                signature_data: signatureData,
            })
            if (!res.success) {
                toast.error(res.error || 'Could not sign consent form')
                return
            }
            setDone(true)
            toast.success('Consent signed successfully')
        } finally {
            setSubmitting(false)
        }
    }

    if (loading) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center p-4">
                <Loader2 className="w-8 h-8 animate-spin text-teal-500" />
            </div>
        )
    }

    if (loadError) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center p-4">
                <Card className="w-full max-w-md text-center">
                    <CardHeader>
                        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
                        <CardTitle>Unable to Open Consent</CardTitle>
                        <CardDescription>{loadError}</CardDescription>
                    </CardHeader>
                </Card>
            </div>
        )
    }

    if (done) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center p-4">
                <Card className="w-full max-w-md text-center">
                    <CardHeader>
                        <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                        <CardTitle>Consent Signed</CardTitle>
                        <CardDescription>
                            Thank you! Your signed consent form has been securely recorded for {formInfo?.clinic_name}.
                        </CardDescription>
                    </CardHeader>
                </Card>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
            <Card className="w-full max-w-xl">
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-teal-500 text-xs font-medium">
                            <ShieldCheck className="w-4 h-4" /> {APP_BRAND.name} Secure Consent
                        </div>
                        {formInfo?.form_type && <Badge variant="outline">{formInfo.form_type}</Badge>}
                    </div>
                    <CardTitle className="text-xl pt-2">{formInfo?.title || 'Consent Form'}</CardTitle>
                    <CardDescription>{formInfo?.clinic_name}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    {formInfo?.content && (
                        <div className="rounded-lg border bg-muted/30 p-4 text-sm whitespace-pre-line max-h-64 overflow-y-auto">
                            {formInfo.content}
                        </div>
                    )}
                    <div className="space-y-1.5">
                        <Label htmlFor="signer-name">Full Name (Patient or Legal Guardian) *</Label>
                        <Input
                            id="signer-name"
                            value={signedByName}
                            onChange={e => setSignedByName(e.target.value)}
                            placeholder="Enter your full name"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <Label>Signature *</Label>
                        <SignaturePad onSave={setSignatureData} />
                        {signatureData && (
                            <p className="text-xs text-emerald-500">Signature applied and ready to submit.</p>
                        )}
                    </div>
                    <Button className="w-full" onClick={handleSubmit} disabled={submitting}>
                        {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                        Confirm &amp; Submit Signature
                    </Button>
                </CardContent>
            </Card>
        </div>
    )
}
