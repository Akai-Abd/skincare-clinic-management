'use server'

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function getMedicinesForTreatment(treatmentId: string) {
    const supabase = await createClient()
    const { data, error } = await supabase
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

export async function addMedicineToTreatment(data: Record<string, any>) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('treatment_medicines')
        .insert({
            treatment_id: data.treatment_id,
            patient_id: data.patient_id,
            medicine_name: data.medicine_name,
            medicine_type: data.medicine_type,
            dosage: data.dosage,
            frequency: data.frequency,
            duration: data.duration,
            timing: data.timing,
            special_instructions: data.special_instructions,
            quantity: data.quantity,
        })

    if (error) return { error: error.message }

    revalidatePath(`/treatments/${data.treatment_id}`)
    return { success: true }
}

export async function removeMedicineFromTreatment(id: string, treatmentId: string) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('treatment_medicines')
        .delete()
        .eq('id', id)

    if (error) return { error: error.message }

    revalidatePath(`/treatments/${treatmentId}`)
    return { success: true }
}
