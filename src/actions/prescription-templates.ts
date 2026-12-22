'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function getTemplates() {
    const supabase = await createClient()
    const { data, error } = await supabase
        .from('prescription_templates')
        .select('*')
        .order('created_at', { ascending: false })

    if (error) {
        console.error('Error fetching templates:', error)
        return []
    }
    return data
}

interface TemplateData {
    template_name: string
    skin_concern?: string
    medicines?: unknown
}

export async function createTemplate(data: TemplateData) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('prescription_templates')
        .insert({
            doctor_id: user.id,
            template_name: data.template_name,
            skin_concern: data.skin_concern,
            medicines: data.medicines,
        })

    if (error) return { error: error.message }

    revalidatePath('/prescription-templates')
    return { success: true }
}

export async function updateTemplate(id: string, data: TemplateData) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('prescription_templates')
        .update({
            template_name: data.template_name,
            skin_concern: data.skin_concern,
            medicines: data.medicines,
        })
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) return { error: error.message }

    revalidatePath('/prescription-templates')
    return { success: true }
}

export async function deleteTemplate(id: string) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('prescription_templates')
        .delete()
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) return { error: error.message }

    revalidatePath('/prescription-templates')
    return { success: true }
}
