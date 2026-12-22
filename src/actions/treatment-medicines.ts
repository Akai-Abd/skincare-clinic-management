'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicContext } from "@/lib/auth/clinic-context"
import { checkAllergyConflicts, type AllergyRecord } from "@/lib/clinical/safety"
import { logAuditEvent } from "@/lib/audit"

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

    if (!z.string().uuid().safeParse(data.treatment_id).success) {
        return { error: 'Invalid treatment ID' }
    }
    if (!data.medicine_name?.trim()) {
        return { error: 'Medicine name is required' }
    }

    const { data: treatment } = await guard.supabase
        .from('treatments')
        .select('id, patient_id')
        .eq('id', data.treatment_id)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()
    if (!treatment) return { error: 'Treatment not found in active clinic' }

    // Check active structured + legacy allergies before adding treatment medication
    const [{ data: structuredAllergies }, { data: patientRow }] = await Promise.all([
        guard.supabase
            .from('patient_allergies')
            .select('allergen, severity, status')
            .eq('patient_id', treatment.patient_id)
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('status', 'active'),
        guard.supabase
            .from('patients')
            .select('allergies')
            .eq('id', treatment.patient_id)
            .eq('clinic_id', guard.ctx.clinicId)
            .maybeSingle(),
    ])

    const allergyList: AllergyRecord[] = [...((structuredAllergies ?? []) as AllergyRecord[])]
    if (patientRow?.allergies) {
        const legacy = Array.isArray(patientRow.allergies)
            ? patientRow.allergies
            : String(patientRow.allergies)
                  .split(',')
                  .map(s => s.trim())
                  .filter(Boolean)
        for (const allergen of legacy) {
            if (!allergyList.some(a => a.allergen.toLowerCase() === allergen.toLowerCase())) {
                allergyList.push({ allergen, severity: 'moderate', status: 'active' })
            }
        }
    }

    const conflicts = checkAllergyConflicts(allergyList, [data.medicine_name.trim()])
    const severeConflicts = conflicts.filter(
        c => c.severity === 'severe' || c.severity === 'life_threatening'
    )
    if (severeConflicts.length > 0 && !data.allergy_override_reason?.trim()) {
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
            medicine_name: data.medicine_name.trim(),
            medicine_type: data.medicine_type,
            dosage: data.dosage,
            frequency: data.frequency,
            duration: data.duration,
            timing: data.timing,
            special_instructions:
                data.allergy_override_reason?.trim()
                    ? [data.special_instructions, `Allergy override: ${data.allergy_override_reason.trim()}`]
                          .filter(Boolean)
                          .join(' | ')
                    : data.special_instructions,
            quantity: data.quantity,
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
        metadata: { conflictCount: conflicts.length },
    })

    revalidatePath(`/treatments/${data.treatment_id}`)
    return { success: true, data: created, allergyConflicts: conflicts }
}

export async function removeMedicineFromTreatment(id: string, treatmentId: string) {
    const guard = await requireClinicContext('treatments:write')
    if (!guard.ok) return { error: guard.error }

    const { data: treatment } = await guard.supabase
        .from('treatments')
        .select('id')
        .eq('id', treatmentId)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()
    if (!treatment) return { error: 'Treatment not found in active clinic' }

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
