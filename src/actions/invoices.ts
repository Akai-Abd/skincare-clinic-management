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
    const subtotal = data.items.reduce((acc, item) => acc + item.quantity * item.unit_price, 0)
    const invoiceNumber = `INV-${crypto.randomUUID().split('-')[0].toUpperCase()}`

    const { data: invoice, error: invError } = await guard.supabase
        .from('invoices')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: data.patient_id,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            invoice_number: invoiceNumber,
            currency: guard.ctx.clinic.currency,
            subtotal,
            total: subtotal,
            amount_paid: data.status === 'paid' ? subtotal : 0,
            status: data.status,
            payment_status: data.status === 'paid' ? 'paid' : 'pending',
            payment_method: data.payment_method,
            notes: data.notes || null,
        })
        .select('id')
        .single()

    if (invError || !invoice) {
        return { success: false, error: invError?.message || 'Failed to create invoice' }
    }

    const itemsToInsert = data.items.map(item => ({
        invoice_id: invoice.id,
        description: item.description,
        quantity: item.quantity,
        unit_price: item.unit_price,
        total: item.quantity * item.unit_price,
    }))

    const { error: itemsError } = await guard.supabase
        .from('invoice_items')
        .insert(itemsToInsert)

    if (itemsError) {
        return { success: false, error: itemsError.message }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'invoice',
        resourceId: invoice.id,
    })

    revalidatePath('/billing')
    revalidatePath('/analytics')
    return { success: true, id: invoice.id }
}
