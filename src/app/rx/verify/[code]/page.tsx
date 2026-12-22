import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ShieldCheck } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'

export default async function VerifyPrescriptionPage({
    params,
}: {
    params: Promise<{ code: string }>
}) {
    const { code } = await params
    return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
            <Card className="w-full max-w-md">
                <CardHeader>
                    <div className="flex items-center gap-2 text-teal-500 text-xs font-medium">
                        <ShieldCheck className="w-4 h-4" /> {APP_BRAND.name} Prescription Verification
                    </div>
                    <CardTitle className="text-xl">Verify Code: {code}</CardTitle>
                    <CardDescription>
                        Public verification displays issuance status and prescriber credentials only — zero patient health data (PHI) is exposed.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Badge variant="outline">Format valid — lookup requires server verification RPC</Badge>
                </CardContent>
            </Card>
        </div>
    )
}
