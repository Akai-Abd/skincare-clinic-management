'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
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
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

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
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('treatment_medicines')
        .delete()
        .eq('id', id)

    if (error) return { error: error.message }

    revalidatePath(`/treatments/${treatmentId}`)
    return { success: true }
}
