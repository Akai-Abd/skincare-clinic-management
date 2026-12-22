'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

function parseOptionalNonNegative(raw: string | undefined, parser: (v: string) => number): number | null | 'invalid' {
    if (!raw || raw.trim() === '') return null
    const parsed = parser(raw)
    if (!Number.isFinite(parsed) || parsed < 0) return 'invalid'
    return parsed
}

export async function getCatalogItems() {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return []

    const { data, error } = await supabase
        .from('treatment_catalog')
        .select('*')
        .eq('doctor_id', user.id)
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
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const defaultCost = parseOptionalNonNegative(data.default_cost, Number.parseFloat)
    if (defaultCost === 'invalid') return { error: 'Default cost must be a non-negative number' }

    const durationMinutes = parseOptionalNonNegative(data.duration_minutes, v => Number.parseInt(v, 10))
    if (durationMinutes === 'invalid') return { error: 'Duration must be a non-negative integer' }

    const { error } = await supabase
        .from('treatment_catalog')
        .insert({
            doctor_id: user.id,
            name: data.name,
            description: data.description,
            default_cost: defaultCost,
            duration_minutes: durationMinutes,
            category: data.category,
        })

    if (error) return { error: error.message }

    revalidatePath('/treatment-catalog')
    return { success: true }
}

export async function updateCatalogItem(id: string, data: CatalogItemData) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const defaultCost = parseOptionalNonNegative(data.default_cost, Number.parseFloat)
    if (defaultCost === 'invalid') return { error: 'Default cost must be a non-negative number' }

    const durationMinutes = parseOptionalNonNegative(data.duration_minutes, v => Number.parseInt(v, 10))
    if (durationMinutes === 'invalid') return { error: 'Duration must be a non-negative integer' }

    const { error } = await supabase
        .from('treatment_catalog')
        .update({
            name: data.name,
            description: data.description,
            default_cost: defaultCost,
            duration_minutes: durationMinutes,
            category: data.category,
        })
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) return { error: error.message }

    revalidatePath('/treatment-catalog')
    return { success: true }
}

export async function deleteCatalogItem(id: string) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('treatment_catalog')
        .delete()
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) return { error: error.message }

    revalidatePath('/treatment-catalog')
    return { success: true }
}
