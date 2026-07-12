'use server'

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function getCatalogItems() {
    const supabase = await createClient()
    const { data, error } = await supabase
        .from('treatment_catalog')
        .select('*')
        .order('name', { ascending: true })

    if (error) {
        console.error('Error fetching treatment catalog:', error)
        return []
    }
    return data
}

interface CatalogItemData {
    name: string
    description?: string
    default_cost?: string
    duration_minutes?: string
    category?: string
}

export async function createCatalogItem(data: CatalogItemData) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('treatment_catalog')
        .insert({
            doctor_id: user.id,
            name: data.name,
            description: data.description,
            default_cost: data.default_cost ? parseFloat(data.default_cost) : null,
            duration_minutes: data.duration_minutes ? parseInt(data.duration_minutes) : null,
            category: data.category,
        })

    if (error) return { error: error.message }

    revalidatePath('/treatment-catalog')
    return { success: true }
}

export async function updateCatalogItem(id: string, data: CatalogItemData) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('treatment_catalog')
        .update({
            name: data.name,
            description: data.description,
            default_cost: data.default_cost ? parseFloat(data.default_cost) : null,
            duration_minutes: data.duration_minutes ? parseInt(data.duration_minutes) : null,
            category: data.category,
        })
        .eq('id', id)

    if (error) return { error: error.message }

    revalidatePath('/treatment-catalog')
    return { success: true }
}

export async function deleteCatalogItem(id: string) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('treatment_catalog')
        .delete()
        .eq('id', id)

    if (error) return { error: error.message }

    revalidatePath('/treatment-catalog')
    return { success: true }
}
