import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { listAdminClinics } from '@/actions/saas-admin'
import { ClinicsAdminClient } from '@/components/admin/ClinicsAdminClient'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Hospitals · SaaS Admin',
}

export default async function AdminClinicsPage() {
    await requirePlatformAdminPage()
    const result = await listAdminClinics({ page: 1, pageSize: 25 })

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    Hospitals &amp; Tenants
                </h1>
                <p className="text-sm text-muted-foreground">
                    Directory of all onboarded hospitals, active seat counts, subscription expiries, and operator overrides.
                </p>
            </div>
            <ClinicsAdminClient
                initialData={
                    result.success
                        ? result.data
                        : { clinics: [], plans: [], totalCount: 0, page: 1, pageSize: 25, totalPages: 1 }
                }
                initialError={result.success ? null : result.error}
            />
        </div>
    )
}
