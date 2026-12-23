import { redirect } from 'next/navigation'
import { getVerifiedPlatformAdmin } from '@/lib/auth/require-platform-admin'
import { buildSafeAdminNextPath } from '@/lib/licensing/saas-admin-schema'
import { AdminLoginClient } from '@/components/admin/AdminLoginClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Admin Sign In',
    robots: { index: false, follow: false },
}

interface AdminLoginPageProps {
    searchParams: Promise<{ next?: string }>
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
    const resolved = await searchParams
    const safeNext = buildSafeAdminNextPath(resolved.next)
    const admin = await getVerifiedPlatformAdmin()
    if (admin) {
        redirect(safeNext)
    }

    return <AdminLoginClient nextPath={safeNext} />
}
