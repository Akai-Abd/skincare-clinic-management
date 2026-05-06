'use server'

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function getConsentForms(filters?: {
    status?: string
    form_type?: string
    search?: string
    patient_id?: string
}) {
    const supabase = await createClient()

    let query = supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, profile_photo_url), treatments(treatment_name)')
        .order('created_at', { ascending: false })

    if (filters?.status && filters.status !== 'all') {
        query = query.eq('status', filters.status)
    }
    if (filters?.form_type && filters.form_type !== 'all') {
        query = query.eq('form_type', filters.form_type)
    }
    if (filters?.patient_id) {
        query = query.eq('patient_id', filters.patient_id)
    }
    if (filters?.search) {
        query = query.or(`title.ilike.%${filters.search}%,patients.full_name.ilike.%${filters.search}%`)
    }

    const { data, error } = await query

    if (error) {
        console.error('Error fetching consent forms:', error)
        return []
    }

    return data
}

export async function getConsentForm(id: string) {
    const supabase = await createClient()

    const { data, error } = await supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, phone, email, profile_photo_url), treatments(treatment_name)')
        .eq('id', id)
        .single()

    if (error) {
        console.error('Error fetching consent form:', error)
        return null
    }

    return data
}

export async function createConsentForm(data: {
    patient_id: string
    treatment_id?: string
    form_type: string
    title: string
    content?: string
    expires_at?: string
}) {
    const supabase = await createClient()

    const { data: user } = await supabase.auth.getUser()

    const { data: form, error } = await supabase
        .from('consent_forms')
        .insert({
            doctor_id: user.user?.id,
            patient_id: data.patient_id,
            treatment_id: data.treatment_id || null,
            form_type: data.form_type,
            title: data.title,
            content: data.content || '',
            status: 'pending',
            expires_at: data.expires_at || null,
        })
        .select()
        .single()

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/consent-forms')
    return { success: true, data: form }
}

export async function signConsentForm(id: string, data: {
    signature_data: string
    signed_by_name: string
}) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('consent_forms')
        .update({
            status: 'signed',
            signed_at: new Date().toISOString(),
            signature_data: data.signature_data,
            signed_by_name: data.signed_by_name,
        })
        .eq('id', id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/consent-forms/${id}`)
    return { success: true }
}

export async function updateConsentFormStatus(id: string, status: string) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('consent_forms')
        .update({ status })
        .eq('id', id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/consent-forms/${id}`)
    return { success: true }
}

export async function deleteConsentForm(id: string) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('consent_forms')
        .delete()
        .eq('id', id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/consent-forms')
    return { success: true }
}
