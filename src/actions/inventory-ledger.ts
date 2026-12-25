'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext, requireClinicWriteContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'
import {
    clampMovementLimit,
    getInventoryMovementsSchema,
    normalizeMovementDelta,
    recordInventoryMovementSchema,
    type InventoryMovementType,
} from '@/lib/inventory/ledger-schema'

export type { InventoryMovementType }

export interface InventoryMovementRecord {
    id: string
    clinic_id: string
    medicine_id: string
    movement_type: InventoryMovementType
    quantity_delta: number
    batch_number: string | null
    reason: string | null
    reference_id: string | null
    actor_user_id: string | null
    created_at: string
    medicine?: {
        name: string
        category: string | null
        stock: number | null
    } | null
}

const SAFE_RPC_ERROR_MESSAGES = new Set<string>([
    'Insufficient permissions to modify inventory',
    'Invalid inventory movement type',
    'Quantity delta must be non-zero',
    'Restock and return movements must have a positive quantity',
    'Dispense and expired movements must have a negative quantity',
    'A reason is required for stock adjustments',
    'Medicine not found',
    'Insufficient stock for this movement',
    'Stock quantity exceeds supported maximum',
])

function logDbError(event: string, code?: string | null) {
    console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
}

function getSafeRpcError(message: string | undefined, fallback: string): string {
    if (message && SAFE_RPC_ERROR_MESSAGES.has(message)) {
        return message
    }
    return fallback
}

export async function getInventoryMovements(
    rawFilters?: z.input<typeof getInventoryMovementsSchema>
) {
    const guard = await requireClinicContext('inventory:read')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = getInventoryMovementsSchema.safeParse(rawFilters ?? {})
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid movement filter',
        }
    }

    const limit = clampMovementLimit(parsed.data.limit)

    let query = guard.supabase
        .from('inventory_movements')
        .select(
            `*,
             medicine:medicine_catalog!medicine_id (name, category, stock)`
        )
        .eq('clinic_id', guard.ctx.clinicId)
        .order('created_at', { ascending: false })
        .limit(limit)

    if (parsed.data.medicineId) {
        query = query.eq('medicine_id', parsed.data.medicineId)
    }

    const { data, error } = await query

    if (error) {
        logDbError('inventory_movements_fetch_failed', error.code)
        return { success: false as const, error: 'Failed to load inventory movements' }
    }

    return {
        success: true as const,
        data: (data ?? []) as unknown as InventoryMovementRecord[],
    }
}

export async function recordInventoryMovement(
    raw: z.input<typeof recordInventoryMovementSchema>
) {
    const guard = await requireClinicWriteContext('inventory:write')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = recordInventoryMovementSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid inventory movement payload',
        }
    }

    const data = parsed.data
    const normalized = normalizeMovementDelta(data.movement_type, data.quantity_delta)
    if (!normalized.ok) {
        return { success: false as const, error: normalized.error }
    }

    const { data: rpcRes, error: rpcError } = await guard.supabase.rpc(
        'record_inventory_movement_atomic',
        {
            p_clinic_id: guard.ctx.clinicId,
            p_medicine_id: data.medicine_id,
            p_movement_type: data.movement_type,
            p_quantity_delta: normalized.delta,
            p_batch_number: data.batch_number,
            p_reason: data.reason,
            p_reference_id: data.reference_id,
        }
    )

    const result = rpcRes as {
        success?: boolean
        error?: string
        movement_id?: string
        medicine_id?: string
        previous_stock?: number
        stock?: number
    } | null

    if (rpcError || !result?.success) {
        if (rpcError) {
            logDbError('record_inventory_movement_rpc_failed', rpcError.code)
        }
        return {
            success: false as const,
            error: getSafeRpcError(result?.error, 'Failed to record inventory movement'),
        }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'inventory_movement',
        resourceId: result.movement_id ?? data.medicine_id,
        metadata: {
            medicineId: data.medicine_id,
            movementType: data.movement_type,
            quantityDelta: normalized.delta,
            previousStock: result.previous_stock ?? null,
            nextStock: result.stock ?? null,
        },
    })

    revalidatePath('/medicines')

    return {
        success: true as const,
        data: {
            movement_id: result.movement_id ?? null,
            medicine_id: result.medicine_id ?? data.medicine_id,
            previous_stock: Number(result.previous_stock ?? 0),
            stock: Number(result.stock ?? 0),
        },
    }
}
