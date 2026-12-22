'use server'

import { revalidatePath } from "next/cache"
import { requireClinicContext } from "@/lib/auth/clinic-context"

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
}

export async function addMedicineToTreatment(data: AddMedicineData) {
    const guard = await requireClinicContext('treatments:write')
    if (!guard.ok) return { error: guard.error }

    const { data: treatment } = await guard.supabase
        .from('treatments')
        .select('id, patient_id')
        .eq('id', data.treatment_id)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()
    if (!treatment) return { error: 'Treatment not found in active clinic' }

    const { data: created, error } = await guard.supabase
        .from('treatment_medicines')
        .insert({
            treatment_id: treatment.id,
            patient_id: treatment.patient_id,
            medicine_name: data.medicine_name,
            medicine_type: data.medicine_type,
            dosage: data.dosage,
            frequency: data.frequency,
            duration: data.duration,
            timing: data.timing,
            special_instructions: data.special_instructions,
            quantity: data.quantity,
        })
        .select()
        .single()

    if (error) {
        console.error('Error adding medicine to treatment:', error)
        return { error: 'Failed to add medicine to treatment' }
    }

    revalidatePath(`/treatments/${data.treatment_id}`)
    return { success: true, data: created }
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

    revalidatePath(`/treatments/${treatmentId}`)
    return { success: true }
}
