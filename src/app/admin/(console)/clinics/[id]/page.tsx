import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, AlertTriangle } from 'lucide-react'
import { getAdminClinicDetail } from '@/actions/admin-clinics'
import { ClinicDetailClient } from '@/components/admin/ClinicDetailClient'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Hospital 360° · SaaS Admin',
}

interface AdminClinicDetailPageProps {
    params: Promise<{ id: string }>
}

export default async function AdminClinicDetailPage({ params }: AdminClinicDetailPageProps) {
    const admin = await requirePlatformAdminPage()
    if (!resolveAdminRolePermission(admin.role, 'clinics:read')) {
        notFound()
    }

    const { id } = await params
    const result = await getAdminClinicDetail(id)

    if (!result.success) {
        if (result.error === 'Hospital not found' || result.error === 'Invalid identifier') {
            notFound()
        }

        return (
            <div className="space-y-6">
                <Button asChild variant="outline" size="sm">
                    <Link href="/admin/clinics">
                        <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Back to hospitals
                    </Link>
                </Button>
                <Card className="border-red-300 dark:border-red-500/40">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base text-red-900 dark:text-red-200">
                            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                            Unable to load hospital details
                        </CardTitle>
                        <CardDescription>{result.error}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <p className="text-sm text-muted-foreground">
                            Retry loading this hospital or return to the hospitals directory.
                        </p>
                    </CardContent>
                </Card>
            </div>
        )
    }

    const canManage = resolveAdminRolePermission(admin.role, 'clinics:manage')
    const canDelete = resolveAdminRolePermission(admin.role, 'clinics:delete')
    const canViewBilling = resolveAdminRolePermission(admin.role, 'subscriptions:read')
    const canViewAudit = resolveAdminRolePermission(admin.role, 'audit:read')

    return (
        <ClinicDetailClient
            initialData={result.data}
            canManage={canManage}
            canDelete={canDelete}
            canViewBilling={canViewBilling}
            canViewAudit={canViewAudit}
        />
    )
}
