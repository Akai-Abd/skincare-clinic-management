import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'
import { verifyPrescriptionCode } from '@/actions/public-flows'

export default async function VerifyPrescriptionPage({
    params,
}: {
    params: Promise<{ code: string }>
}) {
    const { code } = await params
    const result = await verifyPrescriptionCode(code)

    return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
            <Card className="w-full max-w-md">
                <CardHeader>
                    <div className="flex items-center gap-2 text-teal-500 text-xs font-medium">
                        <ShieldCheck className="w-4 h-4" /> {APP_BRAND.name} Prescription Verification
                    </div>
                    <CardTitle className="text-xl flex items-center gap-2 pt-2">
                        {result.valid ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                        ) : (
                            <AlertCircle className="w-5 h-5 text-rose-500" />
                        )}
                        {result.valid ? 'Authentic Prescription' : result.rateLimited ? 'Too Many Requests' : 'Not Found'}
                    </CardTitle>
                    <CardDescription>
                        Code: <span className="font-mono font-semibold">{code}</span>
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                    {result.valid ? (
                        <>
                            <p><span className="text-muted-foreground">Hospital:</span> <strong>{result.clinic_name || 'Verified Hospital'}</strong></p>
                            <p><span className="text-muted-foreground">Prescriber:</span> <strong>{result.doctor_name || 'Doctor'}</strong></p>
                            {result.specialization && (
                                <p><span className="text-muted-foreground">Specialty:</span> {result.specialization}</p>
                            )}
                            {result.license_number && (
                                <p><span className="text-muted-foreground">Registration No.:</span> {result.license_number}</p>
                            )}
                            {result.issued_at && (
                                <p><span className="text-muted-foreground">Issued:</span> {new Date(result.issued_at).toLocaleDateString(APP_BRAND.defaultLocale)}</p>
                            )}
                            <Badge variant="outline" className="mt-2">Zero patient health data (PHI) exposed</Badge>
                        </>
                    ) : result.rateLimited ? (
                        <p className="text-muted-foreground">
                            Too many verification attempts. Please wait a minute and try again.
                        </p>
                    ) : (
                        <p className="text-muted-foreground">
                            We could not match this verification code to a valid prescription.
                        </p>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
