'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicWriteContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'
import { logActionError } from '@/lib/observability/action-log'

const uuidSchema = z.string().uuid()

const createMedicineSchema = z.object({
    name: z.string().trim().min(2, 'Name is required').max(200),
    category: z.string().trim().min(1, 'Category is required').max(100),
    stock: z.number().int().min(0, 'Stock cannot be negative'),
    unit_price: z.number().finite().min(0, 'Price cannot be negative'),
    min_stock_alert: z.number().int().min(0, 'Threshold cannot be negative').default(10),
    description: z.string().max(1000).optional(),
})

export async function createMedicine(raw: z.infer<typeof createMedicineSchema>) {
    const guard = await requireClinicWriteContext('inventory:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = createMedicineSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid medicine data' }
    }

    const { error } = await guard.supabase.from('medicine_catalog').insert({
        clinic_id: guard.ctx.clinicId,
        doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
        name: parsed.data.name,
        category: parsed.data.category,
        stock: parsed.data.stock,
        unit_price: parsed.data.unit_price,
        min_stock_alert: parsed.data.min_stock_alert,
        description: parsed.data.description || null,
    })

    if (error) {
        logActionError('medicine_create_failed', error)
        return { success: false, error: 'Failed to create medicine' }
    }

    revalidatePath('/medicines')
    return { success: true }
}

export async function updateMedicine(id: string, raw: z.infer<typeof createMedicineSchema>) {
    const guard = await requireClinicWriteContext('inventory:write')
    if (!guard.ok) return { success: false, error: guard.error }

    if (!uuidSchema.safeParse(id).success) {
        return { success: false, error: 'Invalid medicine ID' }
    }

    const parsed = createMedicineSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid medicine data' }
    }

    const { data: updated, error } = await guard.supabase
        .from('medicine_catalog')
        .update({
            name: parsed.data.name,
            category: parsed.data.category,
            stock: parsed.data.stock,
            unit_price: parsed.data.unit_price,
            min_stock_alert: parsed.data.min_stock_alert,
            description: parsed.data.description || null,
        })
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('medicine_update_failed', error)
        return { success: false, error: 'Failed to update medicine' }
    }
    if (!updated) {
        return { success: false, error: 'Medicine not found or update denied' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'medicine_catalog',
        resourceId: id,
    })

    revalidatePath('/medicines')
    revalidatePath(`/medicines/${id}/edit`)
    return { success: true }
}

export async function deleteMedicine(id: string) {
    const guard = await requireClinicWriteContext('inventory:write')
    if (!guard.ok) return { success: false, error: guard.error }

    if (!uuidSchema.safeParse(id).success) {
        return { success: false, error: 'Invalid medicine ID' }
    }

    const { data: deleted, error } = await guard.supabase
        .from('medicine_catalog')
        .delete()
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('medicine_delete_failed', error)
        return { success: false, error: 'Failed to delete medicine' }
    }
    if (!deleted) {
        return { success: false, error: 'Medicine not found or delete denied' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'delete',
        resourceType: 'medicine_catalog',
        resourceId: id,
    })

    revalidatePath('/medicines')
    return { success: true }
}
