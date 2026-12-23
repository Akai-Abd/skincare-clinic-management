import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import Link from "next/link"
import { Plus } from "lucide-react"
import { MedicinesTable } from "@/components/medicines/MedicinesTable"
import { InventoryLedgerPanel } from "@/components/medicines/InventoryLedgerPanel"
import type { InventoryMovementRecord } from "@/actions/inventory-ledger"
import { Medicine } from "@/types"

export const metadata: Metadata = { title: "Medicines" }

export default async function MedicinesPage() {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('inventory:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Medicines</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view medicine inventory.
                </p>
            </div>
        )
    }

    const canWriteInventory = ctx.permissions.has('inventory:write')

    const [medicinesRes, movementsRes] = await Promise.all([
        supabase
            .from('medicine_catalog')
            .select('*')
            .eq('clinic_id', ctx.clinicId)
            .order('name', { ascending: true })
            .limit(100),
        supabase
            .from('inventory_movements')
            .select(`
                *,
                medicine:medicine_catalog!medicine_id (name, category, stock)
            `)
            .eq('clinic_id', ctx.clinicId)
            .order('created_at', { ascending: false })
            .limit(100),
    ])

    const logQueryError = (event: string, code?: string | null) => {
        console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
    }

    if (medicinesRes.error) {
        logQueryError('medicines_catalog_page_fetch_failed', medicinesRes.error.code)
    }
    if (movementsRes.error) {
        logQueryError('medicines_movements_page_fetch_failed', movementsRes.error.code)
    }

    const medicinesLoadError = medicinesRes.error
        ? 'Failed to load medicines catalog. Please refresh the page.'
        : null
    const movementsLoadError = movementsRes.error
        ? 'Failed to load inventory movement ledger. Please refresh the page.'
        : null

    const typedMedicines = medicinesRes.error
        ? []
        : ((medicinesRes.data as unknown as Medicine[]) || [])
    const typedMovements = movementsRes.error
        ? []
        : ((movementsRes.data ?? []) as unknown as InventoryMovementRecord[])
    const medicinesSyncKey = typedMedicines.map((m) => `${m.id}:${m.stock ?? 0}`).join('|')

    return (
        <div className="flex flex-col gap-5 sm:gap-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Medicines</h1>
                    <p className="text-sm text-muted-foreground">Manage hospital inventory and catalogue.</p>
                </div>
                {canWriteInventory && (
                    <Button asChild className="w-full sm:w-auto">
                        <Link href="/medicines/new">
                            <Plus className="mr-2 h-4 w-4" /> Add Medicine
                        </Link>
                    </Button>
                )}
            </div>

            <Tabs defaultValue="inventory" className="space-y-4">
                <TabsList className="w-full justify-start sm:justify-start overflow-x-auto">
                    <TabsTrigger value="inventory">
                        Inventory ({medicinesLoadError ? '—' : typedMedicines.length})
                    </TabsTrigger>
                    <TabsTrigger value="ledger">
                        Movement Ledger ({movementsLoadError ? '—' : typedMovements.length})
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="inventory" className="space-y-4">
                    {medicinesLoadError ? (
                        <div
                            role="alert"
                            className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                        >
                            {medicinesLoadError}
                        </div>
                    ) : (
                        <MedicinesTable key={medicinesSyncKey} medicines={typedMedicines} />
                    )}
                </TabsContent>

                <TabsContent value="ledger">
                    <InventoryLedgerPanel
                        medicines={typedMedicines}
                        movements={typedMovements}
                        canWriteInventory={canWriteInventory}
                        loadError={movementsLoadError}
                    />
                </TabsContent>
            </Tabs>
        </div>
    )
}
