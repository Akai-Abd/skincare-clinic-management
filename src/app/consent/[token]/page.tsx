'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { SignaturePad } from '@/components/consent-forms/SignaturePad'
import { submitPublicConsentSignature } from '@/actions/public-flows'
import { toast } from 'sonner'
import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'

export default function PublicConsentSignPage() {
    const params = useParams<{ token: string }>()
    const [signedByName, setSignedByName] = useState('')
    const [signatureData, setSignatureData] = useState<string>('')
    const [submitting, setSubmitting] = useState(false)
    const [done, setDone] = useState(false)

    async function handleSubmit() {
        if (!signedByName.trim() || !signatureData) {
            toast.error('Please enter your full name and draw your signature')
            return
        }
        setSubmitting(true)
        try {
            const res = await submitPublicConsentSignature({
                token: String(params.token || ''),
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

    if (done) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center p-4">
                <Card className="w-full max-w-md text-center">
                    <CardHeader>
                        <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                        <CardTitle>Consent Signed</CardTitle>
                        <CardDescription>Thank you! Your signed consent form has been recorded securely.</CardDescription>
                    </CardHeader>
                </Card>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
            <Card className="w-full max-w-xl">
                <CardHeader>
                    <div className="flex items-center gap-2 text-teal-500 text-xs font-medium">
                        <ShieldCheck className="w-4 h-4" /> {APP_BRAND.name} Secure Consent
                    </div>
                    <CardTitle className="text-xl">Sign Consent Form</CardTitle>
                    <CardDescription>
                        Review the consent provided by your clinic and sign below using your finger or mouse.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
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
