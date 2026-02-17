'use server'

import { createClient } from "@/lib/supabase/server"

export async function uploadClinicLogo(formData: FormData) {
    const supabase = await createClient()
    const file = formData.get('file') as File

    if (!file) {
        return { error: 'No file uploaded' }
    }

    const fileExt = file.name.split('.').pop()
    const fileName = `clinic-logo-${Date.now()}.${fileExt}`
    const { error: uploadError } = await supabase.storage
        .from('clinic-assets')
        .upload(fileName, file, {
            upsert: true
        })

    if (uploadError) {
        return { error: uploadError.message }
    }

    const { data: { publicUrl } } = supabase.storage
        .from('clinic-assets')
        .getPublicUrl(fileName)

    return { publicUrl }
}
