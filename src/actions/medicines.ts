'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'

const createMedicineSchema = z.object({
    name: z.string().trim().min(2, 'Name is required').max(200),
    category: z.string().trim().min(1, 'Category is required').max(100),
    stock: z.number().int().min(0, 'Stock cannot be negative'),
    unit_price: z.number().finite().min(0, 'Price cannot be negative'),
    min_stock_alert: z.number().int().min(0, 'Threshold cannot be negative').default(10),
    description: z.string().max(1000).optional(),
})

export async function createMedicine(raw: z.infer<typeof createMedicineSchema>) {
    const guard = await requireClinicContext('inventory:write')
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
        console.error('Error creating medicine:', error)
        return { success: false, error: 'Failed to create medicine' }
    }

    revalidatePath('/medicines')
    return { success: true }
}
