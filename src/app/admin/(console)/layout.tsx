import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { AdminShell } from '@/components/admin/AdminShell'

export const dynamic = 'force-dynamic'

export default async function AdminConsoleLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const admin = await requirePlatformAdminPage()
    return (
        <AdminShell
            adminEmail={admin.email}
            role={admin.role}
            isEnvAllowlisted={admin.source === 'env'}
        >
            {children}
        </AdminShell>
    )
}
