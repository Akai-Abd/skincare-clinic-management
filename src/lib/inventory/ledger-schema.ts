import { z } from 'zod'

export const MOVEMENT_TYPES = [
    'restock',
    'dispense',
    'adjustment',
    'expired',
    'return',
] as const

export type InventoryMovementType = (typeof MOVEMENT_TYPES)[number]

export const MAX_MOVEMENT_DELTA = 1_000_000
export const DEFAULT_MOVEMENTS_LIMIT = 50
export const MAX_MOVEMENTS_LIMIT = 100

export function clampMovementLimit(limit?: number): number {
    if (typeof limit !== 'number' || !Number.isFinite(limit)) {
        return DEFAULT_MOVEMENTS_LIMIT
    }
    return Math.min(MAX_MOVEMENTS_LIMIT, Math.max(1, Math.trunc(limit)))
}

export function normalizeMovementDelta(
    movementType: InventoryMovementType,
    rawDelta: number
): { ok: true; delta: number } | { ok: false; error: string } {
    if (!Number.isFinite(rawDelta) || !Number.isInteger(rawDelta)) {
        return { ok: false, error: 'Quantity delta must be a whole number' }
    }
    if (rawDelta === 0) {
        return { ok: false, error: 'Quantity delta must be non-zero' }
    }
    if (Math.abs(rawDelta) > MAX_MOVEMENT_DELTA) {
        return { ok: false, error: 'Quantity delta exceeds maximum allowed limit' }
    }

    if (movementType === 'restock' || movementType === 'return') {
        if (rawDelta <= 0) {
            return {
                ok: false,
                error: 'Restock and return movements must have a positive quantity',
            }
        }
        return { ok: true, delta: rawDelta }
    }

    if (movementType === 'dispense' || movementType === 'expired') {
        return { ok: true, delta: -Math.abs(rawDelta) }
    }

    return { ok: true, delta: rawDelta }
}

export const recordInventoryMovementSchema = z
    .object({
        medicine_id: z.string().uuid('Please select a valid medicine'),
        movement_type: z.enum(MOVEMENT_TYPES),
        quantity_delta: z
            .number()
            .refine((n) => Number.isFinite(n), 'Quantity delta must be a finite number')
            .int('Quantity delta must be a whole number')
            .refine((n) => n !== 0, 'Quantity delta must be non-zero')
            .refine(
                (n) => Math.abs(n) <= MAX_MOVEMENT_DELTA,
                'Quantity delta exceeds maximum allowed limit'
            ),
        batch_number: z.string().trim().max(100, 'Batch number is too long').optional().nullable(),
        reason: z.string().trim().max(500, 'Reason is too long').optional().nullable(),
        reference_id: z.string().uuid('Invalid reference ID').optional().nullable(),
    })
    .superRefine((val, ctx) => {
        const normalized = normalizeMovementDelta(val.movement_type, val.quantity_delta)
        if (!normalized.ok) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['quantity_delta'],
                message: normalized.error,
            })
        }
        if (val.movement_type === 'adjustment' && !val.reason?.trim()) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['reason'],
                message: 'A reason is required for stock adjustments',
            })
        }
    })
    .transform((val) => {
        const normalized = normalizeMovementDelta(val.movement_type, val.quantity_delta)
        return {
            ...val,
            quantity_delta: normalized.ok ? normalized.delta : val.quantity_delta,
            batch_number: val.batch_number?.trim() || null,
            reason: val.reason?.trim() || null,
            reference_id: val.reference_id ?? null,
        }
    })

export const getInventoryMovementsSchema = z
    .object({
        medicineId: z.string().uuid('Invalid medicine ID').optional(),
        limit: z
            .number()
            .optional()
            .transform((val) => clampMovementLimit(val)),
    })
    .default({ limit: DEFAULT_MOVEMENTS_LIMIT })
