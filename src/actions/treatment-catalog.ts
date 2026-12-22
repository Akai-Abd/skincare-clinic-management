'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicContext } from "@/lib/auth/clinic-context"
import { logAuditEvent } from "@/lib/audit"

const uuidSchema = z.string().uuid()

function parseOptionalNonNegative(raw: string | undefined, integerOnly: boolean): number | null | 'invalid' {
    if (!raw || raw.trim() === '') return null
    const trimmed = raw.trim()
    const pattern = integerOnly ? /^\d+$/ : /^\d+(?:\.\d+)?$/
    if (!pattern.test(trimmed)) return 'invalid'
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed) || parsed < 0) return 'invalid'
    return parsed
}

export async function getCatalogItems() {
    const guard = await requireClinicContext('treatments:read')
    if (!guard.ok) return []

    const { data, error } = await guard.supabase
        .from('treatment_catalog')
        .select('*')
        .eq('clinic_id', guard.ctx.clinicId)
        .order('name', { ascending: true })

    if (error) {
        console.error('Error fetching treatment catalog:', error)
        return []
    }
    return data
}

interface CatalogItemData {
    name: string
    description?: string
    default_cost?: string
    duration_minutes?: string
    category?: string
}

export async function createCatalogItem(data: CatalogItemData) {
    const guard = await requireClinicContext('catalog:manage')
    if (!guard.ok) return { error: guard.error }

    const defaultCost = parseOptionalNonNegative(data.default_cost, false)
    if (defaultCost === 'invalid') return { error: 'Default cost must be a non-negative number' }

    const durationMinutes = parseOptionalNonNegative(data.duration_minutes, true)
    if (durationMinutes === 'invalid') return { error: 'Duration must be a non-negative integer' }

    const { error } = await guard.supabase
        .from('treatment_catalog')
        .insert({
            clinic_id: guard.ctx.clinicId,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            name: data.name,
            description: data.description,
            default_cost: defaultCost,
            duration_minutes: durationMinutes,
            category: data.category,
        })

    if (error) {
        console.error('Error creating catalog item:', error)
        return { error: 'Failed to create catalog item' }
    }

    revalidatePath('/treatment-catalog')
    return { success: true }
}

export async function updateCatalogItem(id: string, data: CatalogItemData) {
    const guard = await requireClinicContext('catalog:manage')
    if (!guard.ok) return { error: guard.error }
    if (!uuidSchema.safeParse(id).success) return { error: 'Invalid catalog item ID' }

    const defaultCost = parseOptionalNonNegative(data.default_cost, false)
    if (defaultCost === 'invalid') return { error: 'Default cost must be a non-negative number' }

    const durationMinutes = parseOptionalNonNegative(data.duration_minutes, true)
    if (durationMinutes === 'invalid') return { error: 'Duration must be a non-negative integer' }

    const { data: updated, error } = await guard.supabase
        .from('treatment_catalog')
        .update({
            name: data.name,
            description: data.description,
            default_cost: defaultCost,
            duration_minutes: durationMinutes,
            category: data.category,
        })
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        console.error('Error updating catalog item:', error)
        return { error: 'Failed to update catalog item' }
    }
    if (!updated) return { error: 'Catalog item not found' }

    revalidatePath('/treatment-catalog')
    return { success: true }
}

export async function deleteCatalogItem(id: string) {
    const guard = await requireClinicContext('catalog:manage')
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
        console.error('Error deleting catalog item:', error)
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
