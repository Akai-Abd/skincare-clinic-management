'use server'

import { revalidatePath } from 'next/cache'
import { requireClinicContext, requireClinicWriteContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'
import {
    CUSTOM_FORM_LIMIT,
    getCustomFormDefinitionsSchema,
    saveCustomFormDefinitionSchema,
    toggleCustomFormActiveSchema,
    type CustomFormDefinitionRecord,
    type GetCustomFormDefinitionsInput,
    type SaveCustomFormDefinitionInput,
    type ToggleCustomFormActiveInput,
} from '@/lib/forms/custom-form-schema'

export type {
    CustomFormDefinitionRecord,
    GetCustomFormDefinitionsInput,
    SaveCustomFormDefinitionInput,
    ToggleCustomFormActiveInput,
}

const CUSTOM_FORM_COLUMNS =
    'id, clinic_id, specialty_key, scope, title, fields, is_active, created_at, updated_at'

function logDbError(event: string, code?: string | null) {
    console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
}

export async function getCustomFormDefinitions(options?: GetCustomFormDefinitionsInput) {
    const guard = await requireClinicContext('encounters:read')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = getCustomFormDefinitionsSchema.safeParse(options ?? {})
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid custom form filter',
        }
    }

    let query = guard.supabase
        .from('custom_form_definitions')
        .select(CUSTOM_FORM_COLUMNS)
        .eq('clinic_id', guard.ctx.clinicId)

    if (parsed.data.specialtyKey) {
        query = query.eq('specialty_key', parsed.data.specialtyKey)
    }
    if (parsed.data.scope) {
        query = query.eq('scope', parsed.data.scope)
    }
    if (parsed.data.activeOnly) {
        query = query.eq('is_active', true)
    }

    const { data, error } = await query
        .order('specialty_key', { ascending: true })
        .order('title', { ascending: true })
        .limit(CUSTOM_FORM_LIMIT)

    if (error) {
        logDbError('custom_forms_fetch_failed', error.code)
        return { success: false as const, error: 'Failed to load custom forms' }
    }

    return {
        success: true as const,
        canManage: guard.ctx.permissions.has('custom_forms:manage'),
        data: (data ?? []) as CustomFormDefinitionRecord[],
    }
}

export async function saveCustomFormDefinition(raw: SaveCustomFormDefinitionInput) {
    const guard = await requireClinicWriteContext('custom_forms:manage')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = saveCustomFormDefinitionSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid custom form definition',
        }
    }

    const data = parsed.data
    const now = new Date().toISOString()
    const payload = {
        specialty_key: data.specialty_key,
        scope: data.scope,
        title: data.title,
        fields: data.fields,
        is_active: data.is_active,
        updated_at: now,
    }

    if (data.id) {
        const { data: updated, error: updateError } = await guard.supabase
            .from('custom_form_definitions')
            .update(payload)
            .eq('id', data.id)
            .eq('clinic_id', guard.ctx.clinicId)
            .select('id')
            .maybeSingle()

        if (updateError) {
            logDbError('custom_form_update_failed', updateError.code)
            return { success: false as const, error: 'Failed to update custom form' }
        }
        if (!updated) {
            return { success: false as const, error: 'Custom form not found' }
        }

        await logAuditEvent(guard.supabase, {
            clinicId: guard.ctx.clinicId,
            actorUserId: guard.ctx.userId,
            action: 'update',
            resourceType: 'custom_form_definition',
            resourceId: updated.id,
            metadata: {
                specialtyKey: data.specialty_key,
                scope: data.scope,
                fieldCount: data.fields.length,
                isActive: data.is_active,
            },
        })

        revalidatePath('/settings')
        revalidatePath('/encounters')
        return { success: true as const, id: updated.id }
    }

    const { data: inserted, error: insertError } = await guard.supabase
        .from('custom_form_definitions')
        .insert({
            ...payload,
            clinic_id: guard.ctx.clinicId,
        })
        .select('id')
        .single()

    if (insertError || !inserted) {
        logDbError('custom_form_insert_failed', insertError?.code)
        return { success: false as const, error: 'Failed to create custom form' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'custom_form_definition',
        resourceId: inserted.id,
        metadata: {
            specialtyKey: data.specialty_key,
            scope: data.scope,
            fieldCount: data.fields.length,
            isActive: data.is_active,
        },
    })

    revalidatePath('/settings')
    revalidatePath('/encounters')
    return { success: true as const, id: inserted.id }
}

export async function toggleCustomFormActive(raw: ToggleCustomFormActiveInput) {
    const guard = await requireClinicWriteContext('custom_forms:manage')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = toggleCustomFormActiveSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid custom form toggle request',
        }
    }

    const { data: updated, error: updateError } = await guard.supabase
        .from('custom_form_definitions')
        .update({
            is_active: parsed.data.is_active,
            updated_at: new Date().toISOString(),
        })
        .eq('id', parsed.data.id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (updateError) {
        logDbError('custom_form_toggle_failed', updateError.code)
        return { success: false as const, error: 'Failed to update custom form status' }
    }
    if (!updated) {
        return { success: false as const, error: 'Custom form not found' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'custom_form_definition',
        resourceId: updated.id,
        metadata: {
            isActive: parsed.data.is_active,
        },
    })

    revalidatePath('/settings')
    revalidatePath('/encounters')
    return { success: true as const, id: updated.id }
}
