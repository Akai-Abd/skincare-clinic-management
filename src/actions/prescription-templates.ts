'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicContext } from "@/lib/auth/clinic-context"
import { logAuditEvent } from "@/lib/audit"

const uuidSchema = z.string().uuid()

export async function getTemplates() {
    const guard = await requireClinicContext('prescriptions:read')
    if (!guard.ok) return []

    const { data, error } = await guard.supabase
        .from('prescription_templates')
        .select('*')
        .eq('clinic_id', guard.ctx.clinicId)
        .order('created_at', { ascending: false })

    if (error) {
        console.error('Error fetching templates:', error)
        return []
    }
    return data
}

interface TemplateData {
    template_name: string
    skin_concern?: string
    medicines?: unknown
}

export async function createTemplate(data: TemplateData) {
    const guard = await requireClinicContext('templates:manage')
    if (!guard.ok) return { error: guard.error }

    const { error } = await guard.supabase
        .from('prescription_templates')
        .insert({
            clinic_id: guard.ctx.clinicId,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            template_name: data.template_name,
            skin_concern: data.skin_concern,
            medicines: data.medicines,
        })

    if (error) {
        console.error('Error creating template:', error)
        return { error: 'Failed to create template' }
    }

    revalidatePath('/prescription-templates')
    return { success: true }
}

export async function updateTemplate(id: string, data: TemplateData) {
    const guard = await requireClinicContext('templates:manage')
    if (!guard.ok) return { error: guard.error }
    if (!uuidSchema.safeParse(id).success) return { error: 'Invalid template ID' }

    const { data: updated, error } = await guard.supabase
        .from('prescription_templates')
        .update({
            template_name: data.template_name,
            skin_concern: data.skin_concern,
            medicines: data.medicines,
        })
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        console.error('Error updating template:', error)
        return { error: 'Failed to update template' }
    }
    if (!updated) return { error: 'Template not found' }

    revalidatePath('/prescription-templates')
    return { success: true }
}

export async function deleteTemplate(id: string) {
    const guard = await requireClinicContext('templates:manage')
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
        console.error('Error deleting template:', error)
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
