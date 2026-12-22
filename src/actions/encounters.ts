'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { getSpecialtyPack, isSpecialtyKey, validateDynamicFieldValues } from '@/lib/specialties/registry'
import { logAuditEvent } from '@/lib/audit'

const encounterSchema = z.object({
    patient_id: z.string().uuid(),
    appointment_id: z.string().uuid().optional().nullable(),
    specialty_key: z.string().default('general_medicine'),
    visit_type: z
        .enum(['new', 'follow_up', 'procedure', 'telehealth', 'emergency', 'home_visit', 'vaccination'])
        .default('new'),
    encounter_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    chief_complaint: z.string().max(1000).optional(),
    history_of_present_illness: z.string().max(5000).optional(),
    subjective: z.string().max(5000).optional(),
    objective: z.string().max(5000).optional(),
    assessment: z.string().max(5000).optional(),
    plan: z.string().max(5000).optional(),
    confidential_notes: z.string().max(5000).optional(),
    specialty_data: z.record(z.string(), z.unknown()).optional(),
    follow_up_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    follow_up_instructions: z.string().max(1000).optional(),
})

export async function createEncounter(raw: z.infer<typeof encounterSchema>) {
    const guard = await requireClinicContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = encounterSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid encounter data' }
    }

    const data = parsed.data
    const specKey = isSpecialtyKey(data.specialty_key) ? data.specialty_key : 'general_medicine'
    const pack = getSpecialtyPack(specKey)
    if (data.specialty_data) {
        const validation = validateDynamicFieldValues(pack.encounterFields, data.specialty_data)
        if (!validation.valid) {
            const firstErr = Object.values(validation.errors)[0]
            return { success: false, error: firstErr || 'Invalid specialty field value' }
        }
    }

    const confidential = guard.ctx.permissions.has('encounters:confidential')
        ? data.confidential_notes || null
        : null

    const { data: created, error } = await guard.supabase
        .from('encounters')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: data.patient_id,
            doctor_id: guard.ctx.userId,
            appointment_id: data.appointment_id || null,
            specialty_key: specKey,
            visit_type: data.visit_type,
            encounter_date: data.encounter_date || new Date().toISOString().slice(0, 10),
            chief_complaint: data.chief_complaint || null,
            history_of_present_illness: data.history_of_present_illness || null,
            subjective: data.subjective || null,
            objective: data.objective || null,
            assessment: data.assessment || null,
            plan: data.plan || null,
            confidential_notes: confidential,
            specialty_data: data.specialty_data || {},
            status: 'in_progress',
            follow_up_date: data.follow_up_date || null,
            follow_up_instructions: data.follow_up_instructions || null,
            created_by: guard.ctx.userId,
        })
        .select('id')
        .single()

    if (error || !created) return { success: false, error: error?.message || 'Failed to create encounter' }

    if (data.follow_up_date) {
        await guard.supabase.from('follow_up_recalls').insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: data.patient_id,
            doctor_id: guard.ctx.userId,
            encounter_id: created.id,
            reason: data.follow_up_instructions || 'Scheduled follow-up visit',
            due_date: data.follow_up_date,
            status: 'pending',
        })
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'encounter',
        resourceId: created.id,
    })

    revalidatePath(`/patients/${data.patient_id}`)
    revalidatePath('/queue')
    revalidatePath('/encounters')
    return { success: true, id: created.id }
}

export async function updateEncounterDraft(
    encounterId: string,
    raw: Partial<z.infer<typeof encounterSchema>>
) {
    const guard = await requireClinicContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const updates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
    }
    const allowedFields = [
        'chief_complaint',
        'history_of_present_illness',
        'subjective',
        'objective',
        'assessment',
        'plan',
        'specialty_data',
        'follow_up_date',
        'follow_up_instructions',
    ] as const
    for (const key of allowedFields) {
        if (key in raw) updates[key] = raw[key]
    }
    if ('confidential_notes' in raw && guard.ctx.permissions.has('encounters:confidential')) {
        updates.confidential_notes = raw.confidential_notes
    }

    const { error } = await guard.supabase
        .from('encounters')
        .update(updates)
        .eq('id', encounterId)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) return { success: false, error: error.message }

    revalidatePath(`/encounters/${encounterId}`)
    return { success: true }
}

export async function signEncounter(encounterId: string) {
    const guard = await requireClinicContext('encounters:sign')
    if (!guard.ok) return { success: false, error: guard.error }

    const { error } = await guard.supabase
        .from('encounters')
        .update({
            status: 'signed',
            signed_at: new Date().toISOString(),
            signed_by: guard.ctx.userId,
        })
        .eq('id', encounterId)
        .eq('clinic_id', guard.ctx.clinicId)
        .in('status', ['draft', 'in_progress'])

    if (error) return { success: false, error: error.message }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'sign',
        resourceType: 'encounter',
        resourceId: encounterId,
    })

    revalidatePath(`/encounters/${encounterId}`)
    revalidatePath('/queue')
    return { success: true }
}

export async function addEncounterAddendum(encounterId: string, note: string) {
    const guard = await requireClinicContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const trimmed = note.trim()
    if (!trimmed) return { success: false, error: 'Addendum note cannot be empty' }

    const { error } = await guard.supabase.from('encounter_addenda').insert({
        clinic_id: guard.ctx.clinicId,
        encounter_id: encounterId,
        author_user_id: guard.ctx.userId,
        note: trimmed,
    })

    if (error) return { success: false, error: error.message }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'encounter_addendum',
        resourceId: encounterId,
    })

    revalidatePath(`/encounters/${encounterId}`)
    return { success: true }
}
