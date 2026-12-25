'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicWriteContext } from '@/lib/auth/clinic-context'
import { getSpecialtyPack, isSpecialtyKey, validateDynamicFieldValues } from '@/lib/specialties/registry'
import { logAuditEvent } from '@/lib/audit'
import { formatDateInTimeZone } from '@/lib/utils'
import { logActionError } from '@/lib/observability/action-log'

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
    const guard = await requireClinicWriteContext('encounters:write')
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
            encounter_date: data.encounter_date || formatDateInTimeZone(new Date(), guard.ctx.clinic.timezone),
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

    if (error || !created) {
        if (error) logActionError('encounter_create_failed', error)
        return { success: false, error: 'Failed to create encounter' }
    }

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

const updateEncounterDraftSchema = z.object({
    specialty_key: z.string().optional(),
    visit_type: z
        .enum(['new', 'follow_up', 'procedure', 'telehealth', 'emergency', 'home_visit', 'vaccination'])
        .optional(),
    chief_complaint: z.string().max(1000).optional().nullable(),
    history_of_present_illness: z.string().max(5000).optional().nullable(),
    subjective: z.string().max(5000).optional().nullable(),
    objective: z.string().max(5000).optional().nullable(),
    assessment: z.string().max(5000).optional().nullable(),
    plan: z.string().max(5000).optional().nullable(),
    confidential_notes: z.string().max(5000).optional().nullable(),
    specialty_data: z.record(z.string(), z.unknown()).optional(),
    follow_up_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    follow_up_instructions: z.string().max(1000).optional().nullable(),
})

export async function updateEncounterDraft(
    encounterId: string,
    raw: z.input<typeof updateEncounterDraftSchema>
) {
    const guard = await requireClinicWriteContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(encounterId)
    if (!parsedId.success) return { success: false, error: 'Invalid encounter ID' }

    const parsed = updateEncounterDraftSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid encounter draft data' }
    }

    const { data: existing, error: fetchError } = await guard.supabase
        .from('encounters')
        .select('id, specialty_key, status')
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (fetchError) {
        logActionError('encounter_fetch_failed', fetchError)
        return { success: false, error: 'Failed to load encounter' }
    }
    if (!existing) return { success: false, error: 'Encounter not found' }
    if (existing.status !== 'draft' && existing.status !== 'in_progress') {
        return { success: false, error: 'Encounter is already locked and cannot be edited' }
    }

    const data = parsed.data
    const effectiveSpecKey =
        data.specialty_key !== undefined
            ? isSpecialtyKey(data.specialty_key)
                ? data.specialty_key
                : 'general_medicine'
            : isSpecialtyKey(existing.specialty_key)
              ? existing.specialty_key
              : 'general_medicine'

    if (data.specialty_data !== undefined) {
        const pack = getSpecialtyPack(effectiveSpecKey)
        const validation = validateDynamicFieldValues(pack.encounterFields, data.specialty_data)
        if (!validation.valid) {
            const firstErr = Object.values(validation.errors)[0]
            return { success: false, error: firstErr || 'Invalid specialty field value' }
        }
    }

    const updates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
    }
    const allowedFields = [
        'visit_type',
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
        if (key in data && data[key] !== undefined) updates[key] = data[key]
    }
    if (data.specialty_key !== undefined) {
        updates.specialty_key = effectiveSpecKey
    }
    if ('confidential_notes' in data && data.confidential_notes !== undefined && guard.ctx.permissions.has('encounters:confidential')) {
        updates.confidential_notes = data.confidential_notes
    }

    const { data: updated, error } = await guard.supabase
        .from('encounters')
        .update(updates)
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .in('status', ['draft', 'in_progress'])
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('encounter_draft_update_failed', error)
        return { success: false, error: 'Failed to save encounter record' }
    }
    if (!updated) return { success: false, error: 'Encounter not found or already locked' }

    revalidatePath(`/encounters/${parsedId.data}`)
    return { success: true }
}

export async function signEncounter(encounterId: string) {
    const guard = await requireClinicWriteContext('encounters:sign')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(encounterId)
    if (!parsedId.success) return { success: false, error: 'Invalid encounter ID' }

    const { data: signed, error } = await guard.supabase
        .from('encounters')
        .update({
            status: 'signed',
            signed_at: new Date().toISOString(),
            signed_by: guard.ctx.userId,
        })
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .in('status', ['draft', 'in_progress'])
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('encounter_sign_failed', error)
        return { success: false, error: 'Failed to save encounter record' }
    }
    if (!signed) return { success: false, error: 'Encounter not found or already signed' }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'sign',
        resourceType: 'encounter',
        resourceId: parsedId.data,
    })

    revalidatePath(`/encounters/${parsedId.data}`)
    revalidatePath('/queue')
    return { success: true }
}

export async function addEncounterAddendum(encounterId: string, note: string) {
    const guard = await requireClinicWriteContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(encounterId)
    if (!parsedId.success) return { success: false, error: 'Invalid encounter ID' }

    const parsedNote = z.string().trim().min(1, 'Addendum note cannot be empty').max(5000).safeParse(note)
    if (!parsedNote.success) {
        return { success: false, error: parsedNote.error.issues[0]?.message || 'Invalid addendum note' }
    }

    const { error } = await guard.supabase.from('encounter_addenda').insert({
        clinic_id: guard.ctx.clinicId,
        encounter_id: parsedId.data,
        author_user_id: guard.ctx.userId,
        note: parsedNote.data,
    })

    if (error) {
        logActionError('encounter_addendum_create_failed', error)
        return { success: false, error: 'Failed to save encounter record' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'encounter_addendum',
        resourceId: parsedId.data,
    })

    revalidatePath(`/encounters/${parsedId.data}`)
    return { success: true }
}
