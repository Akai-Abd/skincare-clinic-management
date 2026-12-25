'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicWriteContext } from "@/lib/auth/clinic-context"
import { logAuditEvent } from "@/lib/audit"
import { logActionError } from "@/lib/observability/action-log"

const uuidSchema = z.string().uuid()

const medicineItemSchema = z.object({
    medicine_name: z.string().trim().min(1, 'Medicine name is required').max(200),
    dosage: z.string().trim().max(100).optional(),
    frequency: z.string().trim().max(100).optional(),
    duration: z.string().trim().max(100).optional(),
    instructions: z.string().trim().max(1000).optional(),
})

const templateSchema = z.object({
    template_name: z.string().trim().min(2, 'Template name is required').max(200),
    skin_concern: z.string().trim().max(200).optional(),
    medicines: z.array(medicineItemSchema).min(1, 'At least one medicine is required').max(50),
})

interface TemplateData {
    template_name: string
    skin_concern?: string
    medicines?: unknown
}

export async function createTemplate(data: TemplateData) {
    const guard = await requireClinicWriteContext('templates:manage')
    if (!guard.ok) return { error: guard.error }

    const parsed = templateSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid template data' }
    }

    const { error } = await guard.supabase
        .from('prescription_templates')
        .insert({
            clinic_id: guard.ctx.clinicId,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            template_name: parsed.data.template_name,
            skin_concern: parsed.data.skin_concern,
            medicines: parsed.data.medicines,
        })

    if (error) {
        logActionError('prescription_template_create_failed', error)
        return { error: 'Failed to create template' }
    }

    revalidatePath('/prescription-templates')
    return { success: true }
}

export async function updateTemplate(id: string, data: TemplateData) {
    const guard = await requireClinicWriteContext('templates:manage')
    if (!guard.ok) return { error: guard.error }
    if (!uuidSchema.safeParse(id).success) return { error: 'Invalid template ID' }

    const parsed = templateSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid template data' }
    }

    const { data: updated, error } = await guard.supabase
        .from('prescription_templates')
        .update({
            template_name: parsed.data.template_name,
            skin_concern: parsed.data.skin_concern,
            medicines: parsed.data.medicines,
        })
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('prescription_template_update_failed', error)
        return { error: 'Failed to update template' }
    }
    if (!updated) return { error: 'Template not found' }

    revalidatePath('/prescription-templates')
    return { success: true }
}

export async function deleteTemplate(id: string) {
    const guard = await requireClinicWriteContext('templates:manage')
    if (!guard.ok) return { error: guard.error }
    if (!uuidSchema.safeParse(id).success) return { error: 'Invalid template ID' }

    const { data: deleted, error } = await guard.supabase
        .from('prescription_templates')
        .delete()
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('prescription_template_delete_failed', error)
        return { error: 'Failed to delete template' }
    }
    if (!deleted) return { error: 'Template not found' }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'delete',
        resourceType: 'prescription_template',
        resourceId: id,
    })

    revalidatePath('/prescription-templates')
    return { success: true }
}
