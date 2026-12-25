'use server'

import { revalidatePath } from 'next/cache'
import { requireClinicContext, requireClinicWriteContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'
import {
    ANC_VISITS_LIMIT,
    pregnancyIdSchema,
    saveAncVisitSchema,
    type AncVisitRecord,
    type SaveAncVisitInput,
} from '@/lib/clinical/anc-schema'

export type { AncVisitRecord, SaveAncVisitInput }

const ANC_VISIT_COLUMNS =
    'id, clinic_id, pregnancy_id, patient_id, visit_date, gestational_weeks, weight_kg, bp, fundal_height_cm, fetal_heart_rate, presentation, urine_protein, notes, next_visit_date, created_at'

function logDbError(event: string, code?: string | null) {
    console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
}

export async function getPregnancyAncVisits(pregnancyId: string) {
    const guard = await requireClinicContext('encounters:read')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = pregnancyIdSchema.safeParse(pregnancyId)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid pregnancy ID',
        }
    }

    const { data, error } = await guard.supabase
        .from('anc_visits')
        .select(ANC_VISIT_COLUMNS)
        .eq('clinic_id', guard.ctx.clinicId)
        .eq('pregnancy_id', parsed.data)
        .order('visit_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(ANC_VISITS_LIMIT)

    if (error) {
        logDbError('anc_visits_fetch_failed', error.code)
        return { success: false as const, error: 'Failed to load antenatal visits' }
    }

    return {
        success: true as const,
        data: (data ?? []) as AncVisitRecord[],
    }
}

export async function saveAncVisit(raw: SaveAncVisitInput) {
    const guard = await requireClinicWriteContext('encounters:write')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = saveAncVisitSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid antenatal visit data',
        }
    }

    const data = parsed.data

    const { data: pregnancy, error: pregnancyError } = await guard.supabase
        .from('pregnancies')
        .select('id')
        .eq('id', data.pregnancy_id)
        .eq('clinic_id', guard.ctx.clinicId)
        .eq('patient_id', data.patient_id)
        .maybeSingle()

    if (pregnancyError) {
        logDbError('anc_visit_pregnancy_verify_failed', pregnancyError.code)
        return { success: false as const, error: 'Failed to verify pregnancy record' }
    }

    if (!pregnancy) {
        return {
            success: false as const,
            error: 'Pregnancy record not found for this patient',
        }
    }

    const { data: inserted, error: insertError } = await guard.supabase
        .from('anc_visits')
        .insert({
            clinic_id: guard.ctx.clinicId,
            pregnancy_id: data.pregnancy_id,
            patient_id: data.patient_id,
            visit_date: data.visit_date,
            gestational_weeks: data.gestational_weeks ?? null,
            weight_kg: data.weight_kg ?? null,
            bp: data.bp,
            fundal_height_cm: data.fundal_height_cm ?? null,
            fetal_heart_rate: data.fetal_heart_rate ?? null,
            presentation: data.presentation,
            urine_protein: data.urine_protein,
            notes: data.notes,
            next_visit_date: data.next_visit_date,
        })
        .select('id')
        .single()

    if (insertError || !inserted) {
        logDbError('anc_visit_insert_failed', insertError?.code)
        return { success: false as const, error: 'Failed to save antenatal visit' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'anc_visit',
        resourceId: inserted.id,
        metadata: {
            pregnancyId: data.pregnancy_id,
            patientId: data.patient_id,
            hasNextVisitDate: Boolean(data.next_visit_date),
        },
    })

    revalidatePath(`/patients/${data.patient_id}`)

    return {
        success: true as const,
        id: inserted.id,
    }
}
