'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicWriteContext } from "@/lib/auth/clinic-context"
import { logAuditEvent } from "@/lib/audit"
import { logActionError } from "@/lib/observability/action-log"

const uuidSchema = z.string().uuid()

const catalogItemSchema = z.object({
    name: z.string().trim().min(2, 'Treatment name is required').max(200),
    description: z.string().trim().max(2000).optional(),
    default_cost: z.string().max(50).optional(),
    duration_minutes: z.string().max(20).optional(),
    category: z.string().trim().max(100).optional(),
})

function parseOptionalNonNegative(raw: string | undefined, integerOnly: boolean): number | null | 'invalid' {
    if (!raw || raw.trim() === '') return null
    const trimmed = raw.trim()
    const pattern = integerOnly ? /^\d+$/ : /^\d+(?:\.\d+)?$/
    if (!pattern.test(trimmed)) return 'invalid'
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed) || parsed < 0) return 'invalid'
    return parsed
}

interface CatalogItemData {
    name: string
    description?: string
    default_cost?: string
    duration_minutes?: string
    category?: string
}

export async function createCatalogItem(data: CatalogItemData) {
    const guard = await requireClinicWriteContext('catalog:manage')
    if (!guard.ok) return { error: guard.error }

    const parsed = catalogItemSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid catalog item data' }
    }

    const defaultCost = parseOptionalNonNegative(parsed.data.default_cost, false)
    if (defaultCost === 'invalid') return { error: 'Default cost must be a non-negative number' }

    const durationMinutes = parseOptionalNonNegative(parsed.data.duration_minutes, true)
    if (durationMinutes === 'invalid') return { error: 'Duration must be a non-negative integer' }

    const { error } = await guard.supabase
        .from('treatment_catalog')
        .insert({
            clinic_id: guard.ctx.clinicId,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            name: parsed.data.name,
            description: parsed.data.description,
            default_cost: defaultCost,
            duration_minutes: durationMinutes,
            category: parsed.data.category,
        })

    if (error) {
        logActionError('catalog_item_create_failed', error)
        return { error: 'Failed to create catalog item' }
    }

    revalidatePath('/treatment-catalog')
    return { success: true }
}

export async function updateCatalogItem(id: string, data: CatalogItemData) {
    const guard = await requireClinicWriteContext('catalog:manage')
    if (!guard.ok) return { error: guard.error }
    if (!uuidSchema.safeParse(id).success) return { error: 'Invalid catalog item ID' }

    const parsed = catalogItemSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid catalog item data' }
    }

    const defaultCost = parseOptionalNonNegative(parsed.data.default_cost, false)
    if (defaultCost === 'invalid') return { error: 'Default cost must be a non-negative number' }

    const durationMinutes = parseOptionalNonNegative(parsed.data.duration_minutes, true)
    if (durationMinutes === 'invalid') return { error: 'Duration must be a non-negative integer' }

    const { data: updated, error } = await guard.supabase
        .from('treatment_catalog')
        .update({
            name: parsed.data.name,
            description: parsed.data.description,
            default_cost: defaultCost,
            duration_minutes: durationMinutes,
            category: parsed.data.category,
        })
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('catalog_item_update_failed', error)
        return { error: 'Failed to update catalog item' }
    }
    if (!updated) return { error: 'Catalog item not found' }

    revalidatePath('/treatment-catalog')
    return { success: true }
}

export async function deleteCatalogItem(id: string) {
    const guard = await requireClinicWriteContext('catalog:manage')
    if (!guard.ok) return { error: guard.error }
    if (!uuidSchema.safeParse(id).success) return { error: 'Invalid catalog item ID' }

    const { data: deleted, error } = await guard.supabase
        .from('treatment_catalog')
        .delete()
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('catalog_item_delete_failed', error)
        return { error: 'Failed to delete catalog item' }
    }
    if (!deleted) return { error: 'Catalog item not found' }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'delete',
        resourceType: 'treatment_catalog',
        resourceId: id,
    })

    revalidatePath('/treatment-catalog')
    return { success: true }
}
