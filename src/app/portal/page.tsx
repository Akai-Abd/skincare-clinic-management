import type { Metadata } from 'next'
import { PatientPortalClient } from '@/components/portal/PatientPortalClient'

export const metadata: Metadata = { title: 'Patient Portal' }

export default function PatientPortalPage() {
    return <PatientPortalClient />
}
