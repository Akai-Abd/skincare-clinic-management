import { z } from 'zod'

export type PaymentMethod =
    | 'cash'
    | 'card'
    | 'upi'
    | 'bank_transfer'
    | 'insurance'
    | 'cheque'
    | 'wallet'
    | 'other'

export type ClaimStatus =
    | 'draft'
    | 'submitted'
    | 'pre_auth'
    | 'approved'
    | 'rejected'
    | 'settled'

export type PatientPackageStatus = 'active' | 'completed' | 'expired' | 'cancelled'

export const MAX_MONETARY_AMOUNT = 100_000_000

export const PAYMENT_METHODS = [
    'cash',
    'card',
    'upi',
    'bank_transfer',
    'insurance',
    'cheque',
    'wallet',
    'other',
] as const

export const CLAIM_STATUSES = [
    'draft',
    'submitted',
    'pre_auth',
    'approved',
    'rejected',
    'settled',
] as const

export const CLAIM_STATUS_TRANSITIONS: Record<ClaimStatus, readonly ClaimStatus[]> = {
    draft: ['submitted', 'pre_auth'],
    pre_auth: ['approved', 'rejected'],
    submitted: ['approved', 'rejected'],
    approved: ['settled'],
    rejected: [],
    settled: [],
}

export function isValidClaimTransition(from: ClaimStatus, to: ClaimStatus): boolean {
    const allowed = CLAIM_STATUS_TRANSITIONS[from] ?? []
    return allowed.includes(to)
}

export function roundMoney(value: number): number {
    return Number(value.toFixed(2))
}

export function validateApprovedAmount(
    approved: number,
    claimed: number
): { ok: true; value: number } | { ok: false; error: string } {
    if (!Number.isFinite(approved) || approved < 0) {
        return { ok: false, error: 'Approved amount must be zero or greater' }
    }
    const rounded = roundMoney(approved)
    if (!Number.isFinite(rounded) || rounded < 0) {
        return { ok: false, error: 'Approved amount must be zero or greater' }
    }
    if (!Number.isFinite(claimed) || rounded > claimed) {
        return { ok: false, error: 'Approved amount cannot exceed claimed amount' }
    }
    return { ok: true, value: rounded }
}

const finitePositiveMoney = (label: string) =>
    z
        .number()
        .refine((n) => Number.isFinite(n), `${label} must be a finite number`)
        .positive(`${label} must be greater than zero`)
        .max(MAX_MONETARY_AMOUNT, `${label} exceeds maximum allowed limit`)
        .refine((n) => roundMoney(n) > 0, `${label} must be at least 0.01`)

const finiteNonNegativeMoney = (label: string) =>
    z
        .number()
        .refine((n) => Number.isFinite(n), `${label} must be a finite number`)
        .min(0, `${label} must be zero or greater`)
        .max(MAX_MONETARY_AMOUNT, `${label} exceeds maximum allowed limit`)

export const recordInvoicePaymentSchema = z.object({
    invoice_id: z.string().uuid('Invalid invoice ID'),
    amount: finitePositiveMoney('Payment amount'),
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().trim().max(120).optional().nullable(),
    is_refund: z.boolean().default(false),
    notes: z.string().trim().max(500).optional().nullable(),
})

export const createPackageSchema = z.object({
    name: z.string().trim().min(1, 'Package name is required').max(160),
    description: z.string().trim().max(1000).optional().nullable(),
    specialty_key: z.string().trim().max(80).optional().nullable(),
    total_sessions: z
        .number()
        .refine((n) => Number.isFinite(n), 'Total sessions must be a finite number')
        .int()
        .min(1, 'Total sessions must be at least 1')
        .max(1000, 'Total sessions cannot exceed 1000'),
    price: finitePositiveMoney('Package price'),
    validity_days: z
        .number()
        .refine((n) => Number.isFinite(n), 'Validity days must be a finite number')
        .int()
        .min(1, 'Validity days must be at least 1')
        .max(3650, 'Validity days cannot exceed 3650')
        .optional()
        .nullable()
        .default(365),
})

export const assignPatientPackageSchema = z.object({
    patient_id: z.string().uuid('Please select a valid patient'),
    package_id: z.string().uuid('Please select a valid package'),
    amount_paid: finiteNonNegativeMoney('Amount paid').default(0),
})

export const consumePatientPackageSessionSchema = z.object({
    patient_package_id: z.string().uuid('Invalid patient package ID'),
    delta: z
        .number()
        .refine((n) => Number.isFinite(n), 'Session delta must be a finite number')
        .int()
        .min(-100, 'Session delta is out of range')
        .max(100, 'Session delta is out of range')
        .refine((n) => n !== 0, 'Session delta must be non-zero')
        .default(1),
})

export const createInsuranceClaimSchema = z.object({
    patient_id: z.string().uuid('Please select a valid patient'),
    invoice_id: z.string().uuid('Invalid invoice ID').optional().nullable(),
    insurer_name: z.string().trim().min(1, 'Insurer name is required').max(160),
    policy_number: z.string().trim().max(100).optional().nullable(),
    claim_reference: z.string().trim().max(100).optional().nullable(),
    claimed_amount: finitePositiveMoney('Claimed amount'),
    status: z.enum(['draft', 'submitted', 'pre_auth']).default('draft'),
    notes: z.string().trim().max(1000).optional().nullable(),
})

export const updateInsuranceClaimStatusSchema = z.object({
    claim_id: z.string().uuid('Invalid claim ID'),
    status: z.enum(CLAIM_STATUSES),
    approved_amount: finiteNonNegativeMoney('Approved amount').optional(),
    claim_reference: z.string().trim().max(100).optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
})
