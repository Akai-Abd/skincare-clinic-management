'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export interface SavePatientInput {
    id?: string
    full_name: string
    phone: string
    email?: string | null
    date_of_birth?: string | null
    age?: number | null
    gender: string
    address_street?: string
    address_city?: string
    skin_type?: string
    medical_history?: string
    allergies?: string[]
    profile_photo_url?: string | null
}

export async function savePatient(input: SavePatientInput) {
    const [supabase, user] = await Promise.all([
        createClient(),
        getAuthUser(),
    ])

    if (!user) {
        return { success: false, error: "Not authenticated" }
    }

    const payload = {
        doctor_id: user.id,
        full_name: input.full_name,
        phone: input.phone,
        email: input.email || null,
        date_of_birth: input.date_of_birth || null,
        age: input.age ?? null,
        gender: input.gender,
        address_street: input.address_street || null,
        address_city: input.address_city || null,
        skin_type: input.skin_type || null,
        medical_history: input.medical_history || null,
        allergies: input.allergies || [],
        profile_photo_url: input.profile_photo_url || null,
        updated_at: new Date().toISOString(),
    }

    if (input.id) {
        const { error } = await supabase
            .from('patients')
            .update(payload)
            .eq('id', input.id)
            .eq('doctor_id', user.id)

        if (error) {
            console.error('Error updating patient:', error)
            return { success: false, error: error.message }
        }
    } else {
        const patientCode = `PT-${crypto.randomUUID().split('-')[0].toUpperCase()}`
        const { error } = await supabase
            .from('patients')
            .insert({
                ...payload,
                patient_code: patientCode,
            })

        if (error) {
            console.error('Error creating patient:', error)
            return { success: false, error: error.message }
        }
    }

    revalidatePath('/patients')
    revalidatePath('/dashboard')
    return { success: true }
}

export async function deletePatient(id: string) {
    const [supabase, user] = await Promise.all([
        createClient(),
        getAuthUser(),
    ])

    if (!user) {
        return { success: false, error: "Not authenticated" }
    }

    const { error } = await supabase
        .from('patients')
        .delete()
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) {
        console.error('Error deleting patient:', error)
        return { success: false, error: error.message }
    }

    revalidatePath('/patients')
    revalidatePath('/dashboard')
    return { success: true }
}
