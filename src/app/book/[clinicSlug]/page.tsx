import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { APP_BRAND } from '@/lib/brand'
import { Calendar } from 'lucide-react'

export default async function PublicBookingPage({
    params,
}: {
    params: Promise<{ clinicSlug: string }>
}) {
    const { clinicSlug } = await params
    const displayName = clinicSlug
        .replace(/-[a-f0-9]{6}$/i, '')
        .split('-')
        .map(w => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ')

    return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
            <Card className="w-full max-w-lg">
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <Badge variant="outline">{APP_BRAND.name}</Badge>
                        <Calendar className="w-5 h-5 text-teal-500" />
                    </div>
                    <CardTitle className="text-2xl pt-2">Book Appointment — {displayName || 'Clinic'}</CardTitle>
                    <CardDescription>
                        Public online booking link ready. Connect your Supabase service-role booking endpoint or enable public slot RPC to accept direct unauthenticated bookings.
                    </CardDescription>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground space-y-2">
                    <p>Clinic slug: <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{clinicSlug}</code></p>
                    <p>Please verify clinic availability in the dashboard under Appointments &amp; Settings.</p>
                </CardContent>
            </Card>
        </div>
    )
}
