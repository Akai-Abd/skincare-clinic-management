'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'

const createInvoiceSchema = z.object({
    patient_id: z.string().uuid('Please select a valid patient'),
    payment_method: z.string().trim().min(1).max(60),
    status: z.enum(['draft', 'pending', 'paid', 'cancelled']),
    notes: z.string().max(2000).optional(),
    items: z
        .array(
            z.object({
                description: z.string().trim().min(1, 'Description is required').max(300),
                quantity: z.number().finite().positive('Quantity must be greater than 0'),
                unit_price: z.number().finite().min(0, 'Price must be non-negative'),
            })
        )
        .min(1, 'At least one item is required'),
})

export async function createInvoice(raw: z.infer<typeof createInvoiceSchema>) {
    const guard = await requireClinicContext('billing:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = createInvoiceSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid invoice details' }
    }

    const data = parsed.data
    const invoiceNumber = `INV-${crypto.randomUUID().split('-')[0].toUpperCase()}`

    const { data: rpcRes, error: rpcError } = await guard.supabase.rpc('create_invoice_atomic', {
        p_clinic_id: guard.ctx.clinicId,
        p_patient_id: data.patient_id,
        p_doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
        p_invoice_number: invoiceNumber,
        p_currency: guard.ctx.clinic.currency,
        p_status: data.status,
        p_payment_method: data.payment_method,
        p_notes: data.notes || null,
        p_items: data.items,
    })

    const result = rpcRes as { success?: boolean; id?: string; error?: string } | null
    if (rpcError || !result?.success || !result.id) {
        if (rpcError) {
            console.error('Error creating invoice:', rpcError)
        }
        return {
            success: false,
            error: result?.error || 'Failed to create invoice',
        }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'invoice',
        resourceId: result.id,
    })

    revalidatePath('/billing')
    revalidatePath('/analytics')
    return { success: true, id: result.id }
}
