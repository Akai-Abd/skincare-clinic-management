'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicContext } from "@/lib/auth/clinic-context"
import { checkAllergyConflicts } from "@/lib/clinical/safety"
import { fetchActivePatientAllergies } from "@/lib/clinical/allergies"
import { logAuditEvent } from "@/lib/audit"

const uuidSchema = z.string().uuid()

const addTreatmentMedicineSchema = z.object({
    treatment_id: uuidSchema,
    patient_id: uuidSchema.optional().or(z.literal('')),
    medicine_name: z.string().trim().min(1, 'Medicine name is required').max(200),
    medicine_type: z.string().max(100).optional(),
    dosage: z.string().max(100).optional(),
    frequency: z.string().max(100).optional(),
    duration: z.string().max(100).optional(),
    timing: z.array(z.string().max(50)).max(20).optional(),
    special_instructions: z.string().max(1000).optional(),
    quantity: z.string().max(100).optional(),
    allergy_override_reason: z.string().max(500).optional(),
})

export async function getMedicinesForTreatment(treatmentId: string) {
    const guard = await requireClinicContext('treatments:read')
    if (!guard.ok) return []

    const { data: treatment } = await guard.supabase
        .from('treatments')
        .select('id')
        .eq('id', treatmentId)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()
    if (!treatment) return []

    const { data, error } = await guard.supabase
        .from('treatment_medicines')
        .select('*')
        .eq('treatment_id', treatmentId)
        .order('created_at', { ascending: true })

    if (error) {
        console.error('Error fetching treatment medicines:', error)
        return []
    }
    return data
}

interface AddMedicineData {
    treatment_id: string
    patient_id: string
    medicine_name: string
    medicine_type?: string
    dosage?: string
    frequency?: string
    duration?: string
    timing?: string[]
    special_instructions?: string
    quantity?: string
    allergy_override_reason?: string
}

export async function addMedicineToTreatment(data: AddMedicineData) {
    const guard = await requireClinicContext('treatments:write')
    if (!guard.ok) return { error: guard.error }

    const parsed = addTreatmentMedicineSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid medicine details' }
    }
    const input = parsed.data

    const { data: treatment } = await guard.supabase
        .from('treatments')
        .select('id, patient_id')
        .eq('id', input.treatment_id)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()
    if (!treatment) return { error: 'Treatment not found in active hospital' }

    const allergyRes = await fetchActivePatientAllergies(
        guard.supabase,
        guard.ctx.clinicId,
        treatment.patient_id
    )
    if (!allergyRes.ok) {
        return { error: allergyRes.error }
    }

    const conflicts = checkAllergyConflicts(allergyRes.allergies, [input.medicine_name])
    const severeConflicts = conflicts.filter(
        c => c.severity === 'severe' || c.severity === 'life_threatening'
    )
    if (severeConflicts.length > 0 && !input.allergy_override_reason?.trim()) {
        return {
            error: `Blocking allergy conflict: ${severeConflicts[0].medicineName} (${severeConflicts[0].reason}). Document an override reason to proceed.`,
            allergyConflicts: conflicts,
        }
    }

    const { data: created, error } = await guard.supabase
        .from('treatment_medicines')
        .insert({
            treatment_id: treatment.id,
            patient_id: treatment.patient_id,
            medicine_name: input.medicine_name,
            medicine_type: input.medicine_type,
            dosage: input.dosage,
            frequency: input.frequency,
            duration: input.duration,
            timing: input.timing,
            special_instructions: input.special_instructions,
            quantity: input.quantity,
        })
        .select()
        .single()

    if (error) {
        console.error('Error adding medicine to treatment:', error)
        return { error: 'Failed to add medicine to treatment' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: conflicts.length > 0 ? 'override' : 'create',
        resourceType: 'treatment_medicine',
        resourceId: created?.id ?? treatment.id,
        metadata: {
            conflictCount: conflicts.length,
            overrideDocumented: Boolean(input.allergy_override_reason?.trim()),
        },
    })

    revalidatePath(`/treatments/${input.treatment_id}`)
    return { success: true, data: created, allergyConflicts: conflicts }
}

export async function removeMedicineFromTreatment(id: string, treatmentId: string) {
    const guard = await requireClinicContext('treatments:write')
    if (!guard.ok) return { error: guard.error }

    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(treatmentId).success) {
        return { error: 'Invalid identifier' }
    }

    const { data: treatment } = await guard.supabase
        .from('treatments')
        .select('id')
        .eq('id', treatmentId)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()
    if (!treatment) return { error: 'Treatment not found in active hospital' }

    const { data: deleted, error } = await guard.supabase
        .from('treatment_medicines')
        .delete()
        .eq('id', id)
        .eq('treatment_id', treatment.id)
        .select('id')
        .maybeSingle()

    if (error) {
        console.error('Error removing medicine from treatment:', error)
        return { error: 'Failed to remove medicine from treatment' }
    }
    if (!deleted) return { error: 'Medicine entry not found' }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'delete',
        resourceType: 'treatment_medicine',
        resourceId: id,
    })

    revalidatePath(`/treatments/${treatmentId}`)
    return { success: true }
}
