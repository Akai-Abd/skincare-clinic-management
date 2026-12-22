import { notFound } from 'next/navigation'
import { getPublicClinicForBooking } from '@/actions/public-flows'
import { PublicBookingClient } from '@/components/public/PublicBookingClient'

export default async function PublicBookingPage({
    params,
}: {
    params: Promise<{ clinicSlug: string }>
}) {
    const { clinicSlug } = await params
    const clinic = await getPublicClinicForBooking(clinicSlug)

    if (!clinic) {
        notFound()
    }

    return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
            <PublicBookingClient clinic={clinic} />
        </div>
    )
}
