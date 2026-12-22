import { notFound } from 'next/navigation'
import { SetupClient } from './setup-client'

export const dynamic = 'force-dynamic'

export default function SetupPage() {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PUBLIC_SETUP !== 'true') {
        notFound()
    }
    return <SetupClient />
}
