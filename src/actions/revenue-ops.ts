'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'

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

export interface PaymentRecord {
    id: string
    clinic_id: string
    invoice_id: string
    patient_id: string | null
    amount: number
    currency: string
    method: PaymentMethod
    reference: string | null
    is_refund: boolean
    notes: string | null
    recorded_by: string | null
    paid_at: string
    created_at: string
}

export interface PackageRecord {
    id: string
    clinic_id: string
    specialty_key: string | null
    name: string
    description: string | null
    total_sessions: number
    price: number
    validity_days: number | null
    is_active: boolean
    created_at: string
}

export interface PatientPackageRecord {
    id: string
    clinic_id: string
    patient_id: string
    package_id: string
    sessions_total: number
    sessions_used: number
    amount_paid: number
    status: PatientPackageStatus
    expires_at: string | null
    purchased_at: string
    patient?: { full_name: string } | null
    package?: { name: string } | null
}

export interface InsuranceClaimRecord {
    id: string
    clinic_id: string
    patient_id: string
    invoice_id: string | null
    insurer_name: string
    policy_number: string | null
    claim_reference: string | null
    claimed_amount: number
    approved_amount: number | null
    status: ClaimStatus
    notes: string | null
    submitted_at: string | null
    settled_at: string | null
    created_at: string
    patient?: { full_name: string } | null
    invoice?: { invoice_number: string; total: number } | null
}

const MAX_MONETARY_AMOUNT = 100_000_000

const PAYMENT_METHODS = [
    'cash',
    'card',
    'upi',
    'bank_transfer',
    'insurance',
    'cheque',
    'wallet',
    'other',
] as const

const CLAIM_STATUSES = [
    'draft',
    'submitted',
    'pre_auth',
    'approved',
    'rejected',
    'settled',
] as const

const CLAIM_STATUS_TRANSITIONS: Record<ClaimStatus, readonly ClaimStatus[]> = {
    draft: ['submitted', 'pre_auth'],
    pre_auth: ['approved', 'rejected'],
    submitted: ['approved', 'rejected'],
    approved: ['settled'],
    rejected: [],
    settled: [],
}

const SAFE_RPC_ERROR_MESSAGES = new Set<string>([
    'Insufficient permissions to record payments',
    'Payment amount must be greater than zero',
    'Invalid payment method',
    'Invoice not found',
    'Cannot record a payment or refund on a cancelled, void, or refunded invoice',
    'Refund amount exceeds amount paid',
    'Payment amount exceeds remaining invoice balance',
    'Insufficient permissions to update patient packages',
    'Session delta must be non-zero',
    'Patient package not found',
    'Package is not active',
    'Package has expired',
    'Used sessions cannot be negative',
    'Insufficient remaining package sessions',
])

const finitePositiveMoney = (label: string) =>
    z
        .number()
        .refine((n) => Number.isFinite(n), `${label} must be a finite number`)
        .positive(`${label} must be greater than zero`)
        .max(MAX_MONETARY_AMOUNT, `${label} exceeds maximum allowed limit`)

const finiteNonNegativeMoney = (label: string) =>
    z
        .number()
        .refine((n) => Number.isFinite(n), `${label} must be a finite number`)
        .min(0, `${label} must be zero or greater`)
        .max(MAX_MONETARY_AMOUNT, `${label} exceeds maximum allowed limit`)

const recordInvoicePaymentSchema = z.object({
    invoice_id: z.string().uuid('Invalid invoice ID'),
    amount: finitePositiveMoney('Payment amount'),
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().trim().max(120).optional().nullable(),
    is_refund: z.boolean().default(false),
    notes: z.string().trim().max(500).optional().nullable(),
})

const createPackageSchema = z.object({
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

const assignPatientPackageSchema = z.object({
    patient_id: z.string().uuid('Please select a valid patient'),
    package_id: z.string().uuid('Please select a valid package'),
    amount_paid: finiteNonNegativeMoney('Amount paid').default(0),
})

const consumePatientPackageSessionSchema = z.object({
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

const createInsuranceClaimSchema = z.object({
    patient_id: z.string().uuid('Please select a valid patient'),
    invoice_id: z.string().uuid('Invalid invoice ID').optional().nullable(),
    insurer_name: z.string().trim().min(1, 'Insurer name is required').max(160),
    policy_number: z.string().trim().max(100).optional().nullable(),
    claim_reference: z.string().trim().max(100).optional().nullable(),
    claimed_amount: finitePositiveMoney('Claimed amount'),
    status: z.enum(['draft', 'submitted', 'pre_auth']).default('draft'),
    notes: z.string().trim().max(1000).optional().nullable(),
})

const updateInsuranceClaimStatusSchema = z.object({
    claim_id: z.string().uuid('Invalid claim ID'),
    status: z.enum(CLAIM_STATUSES),
    approved_amount: finiteNonNegativeMoney('Approved amount').optional(),
    claim_reference: z.string().trim().max(100).optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
})

function logDbError(event: string, code?: string | null) {
    console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
}

function getSafeRpcError(message: string | undefined, fallback: string): string {
    if (message && SAFE_RPC_ERROR_MESSAGES.has(message)) {
        return message
    }
    return fallback
}

export async function getInvoicePayments(invoiceId: string) {
    const guard = await requireClinicContext('billing:read')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsedId = z.string().uuid('Invalid invoice ID').safeParse(invoiceId)
    if (!parsedId.success) return { success: false as const, error: 'Invalid invoice ID' }

    const { data, error } = await guard.supabase
        .from('payments')
        .select('*')
        .eq('clinic_id', guard.ctx.clinicId)
        .eq('invoice_id', parsedId.data)
        .order('paid_at', { ascending: false })
        .limit(200)

    if (error) {
        logDbError('invoice_payments_fetch_failed', error.code)
        return { success: false as const, error: 'Failed to load payment history' }
    }

    return { success: true as const, data: (data ?? []) as PaymentRecord[] }
}

export async function getBillingPackagesAndClaims() {
    const guard = await requireClinicContext('billing:read')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const [packagesRes, patientPackagesRes, claimsRes] = await Promise.all([
        guard.supabase
            .from('packages')
            .select('*')
            .eq('clinic_id', guard.ctx.clinicId)
            .order('created_at', { ascending: false })
            .limit(200),
        guard.supabase
            .from('patient_packages')
            .select(
                `*,
                 patient:patients!patient_id (full_name),
                 package:packages!package_id (name)`
            )
            .eq('clinic_id', guard.ctx.clinicId)
            .order('purchased_at', { ascending: false })
            .limit(200),
        guard.supabase
            .from('insurance_claims')
            .select(
                `*,
                 patient:patients!patient_id (full_name),
                 invoice:invoices!invoice_id (invoice_number, total)`
            )
            .eq('clinic_id', guard.ctx.clinicId)
            .order('created_at', { ascending: false })
            .limit(200),
    ])

    if (packagesRes.error || patientPackagesRes.error || claimsRes.error) {
        logDbError(
            'billing_packages_claims_fetch_failed',
            packagesRes.error?.code ?? patientPackagesRes.error?.code ?? claimsRes.error?.code
        )
        return { success: false as const, error: 'Failed to load packages and insurance claims' }
    }

    return {
        success: true as const,
        data: {
            packages: (packagesRes.data ?? []) as PackageRecord[],
            patientPackages: (patientPackagesRes.data ?? []) as unknown as PatientPackageRecord[],
            claims: (claimsRes.data ?? []) as unknown as InsuranceClaimRecord[],
        },
    }
}

export async function recordInvoicePayment(raw: z.input<typeof recordInvoicePaymentSchema>) {
    const guard = await requireClinicContext('billing:write')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = recordInvoicePaymentSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid payment details',
        }
    }

    const data = parsed.data
    const roundedAmount = Number(data.amount.toFixed(2))
    if (!Number.isFinite(roundedAmount) || roundedAmount <= 0) {
        return { success: false as const, error: 'Payment amount must be greater than zero' }
    }

    const { data: rpcRes, error: rpcError } = await guard.supabase.rpc('record_invoice_payment_atomic', {
        p_clinic_id: guard.ctx.clinicId,
        p_invoice_id: data.invoice_id,
        p_amount: roundedAmount,
        p_method: data.method,
        p_reference: data.reference || null,
        p_is_refund: data.is_refund,
        p_notes: data.notes || null,
    })

    const result = rpcRes as {
        success?: boolean
        error?: string
        payment_id?: string
        invoice_id?: string
        amount?: number
        is_refund?: boolean
        amount_paid?: number
        balance_due?: number
        status?: string
        payment_status?: string
    } | null

    if (rpcError || !result?.success) {
        if (rpcError) {
            logDbError('record_invoice_payment_rpc_failed', rpcError.code)
        }
        return {
            success: false as const,
            error: getSafeRpcError(result?.error, 'Failed to record payment'),
        }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'payment',
        resourceId: result.payment_id ?? data.invoice_id,
        metadata: {
            invoiceId: data.invoice_id,
            method: data.method,
            isRefund: data.is_refund,
            amount: roundedAmount,
            nextStatus: result.status ?? null,
        },
    })

    revalidatePath('/billing')
    revalidatePath(`/billing/${data.invoice_id}`)
    revalidatePath(`/billing/${data.invoice_id}/print`)
    revalidatePath('/analytics')

    return {
        success: true as const,
        data: {
            payment_id: result.payment_id ?? null,
            invoice_id: result.invoice_id ?? data.invoice_id,
            amount: Number(result.amount ?? (data.is_refund ? -roundedAmount : roundedAmount)),
            is_refund: Boolean(result.is_refund),
            amount_paid: Number(result.amount_paid ?? 0),
            balance_due: Number(result.balance_due ?? 0),
            status: result.status ?? 'pending',
            payment_status: result.payment_status ?? result.status ?? 'pending',
        },
    }
}

export async function createPackage(raw: z.input<typeof createPackageSchema>) {
    // Strictly requires catalog:manage (clinic_owner / clinic_admin only), even though legacy RLS allows doctor.
    const guard = await requireClinicContext('catalog:manage')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = createPackageSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid package details',
        }
    }

    const data = parsed.data
    const roundedPrice = Number(data.price.toFixed(2))
    if (!Number.isFinite(roundedPrice) || roundedPrice <= 0) {
        return { success: false as const, error: 'Package price must be greater than zero' }
    }

    const { data: inserted, error: insertError } = await guard.supabase
        .from('packages')
        .insert({
            clinic_id: guard.ctx.clinicId,
            name: data.name,
            description: data.description || null,
            specialty_key: data.specialty_key || null,
            total_sessions: data.total_sessions,
            price: roundedPrice,
            validity_days: data.validity_days ?? null,
            is_active: true,
        })
        .select('id')
        .single()

    if (insertError || !inserted) {
        logDbError('create_package_failed', insertError?.code)
        return { success: false as const, error: 'Failed to create treatment package' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'package',
        resourceId: inserted.id,
        metadata: {
            totalSessions: data.total_sessions,
            price: roundedPrice,
        },
    })

    revalidatePath('/billing')
    return { success: true as const, id: inserted.id }
}

export async function assignPatientPackage(raw: z.input<typeof assignPatientPackageSchema>) {
    const guard = await requireClinicContext('billing:write')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = assignPatientPackageSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid package assignment details',
        }
    }

    const data = parsed.data
    const roundedPaid = Number(data.amount_paid.toFixed(2))
    if (!Number.isFinite(roundedPaid) || roundedPaid < 0) {
        return { success: false as const, error: 'Amount paid must be zero or greater' }
    }

    const [patientRes, packageRes] = await Promise.all([
        guard.supabase
            .from('patients')
            .select('id')
            .eq('id', data.patient_id)
            .eq('clinic_id', guard.ctx.clinicId)
            .maybeSingle(),
        guard.supabase
            .from('packages')
            .select('id, total_sessions, validity_days, is_active')
            .eq('id', data.package_id)
            .eq('clinic_id', guard.ctx.clinicId)
            .maybeSingle(),
    ])

    if (patientRes.error || packageRes.error) {
        logDbError('assign_package_lookup_failed', patientRes.error?.code ?? packageRes.error?.code)
        return { success: false as const, error: 'Failed to verify patient or package' }
    }
    if (!patientRes.data) {
        return { success: false as const, error: 'Patient not found in active hospital' }
    }
    if (!packageRes.data || !packageRes.data.is_active) {
        return { success: false as const, error: 'Active package not found in active hospital' }
    }

    let expiresAt: string | null = null
    if (
        typeof packageRes.data.validity_days === 'number' &&
        Number.isFinite(packageRes.data.validity_days) &&
        packageRes.data.validity_days > 0
    ) {
        const expiry = new Date()
        expiry.setUTCDate(expiry.getUTCDate() + Math.floor(packageRes.data.validity_days))
        expiresAt = expiry.toISOString().slice(0, 10)
    }

    const { data: inserted, error: insertError } = await guard.supabase
        .from('patient_packages')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: patientRes.data.id,
            package_id: packageRes.data.id,
            sessions_total: packageRes.data.total_sessions,
            sessions_used: 0,
            amount_paid: roundedPaid,
            status: 'active',
            expires_at: expiresAt,
        })
        .select('id')
        .single()

    if (insertError || !inserted) {
        logDbError('assign_patient_package_failed', insertError?.code)
        return { success: false as const, error: 'Failed to assign package to patient' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'patient_package',
        resourceId: inserted.id,
        metadata: {
            patientId: patientRes.data.id,
            packageId: packageRes.data.id,
            sessionsTotal: packageRes.data.total_sessions,
            amountPaid: roundedPaid,
        },
    })

    revalidatePath('/billing')
    revalidatePath(`/patients/${patientRes.data.id}`)
    return { success: true as const, id: inserted.id }
}

export async function consumePatientPackageSession(
    raw: z.input<typeof consumePatientPackageSessionSchema>
) {
    const guard = await requireClinicContext('billing:write')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = consumePatientPackageSessionSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid session update',
        }
    }

    const data = parsed.data
    const { data: rpcRes, error: rpcError } = await guard.supabase.rpc(
        'consume_patient_package_session_atomic',
        {
            p_clinic_id: guard.ctx.clinicId,
            p_patient_package_id: data.patient_package_id,
            p_delta: data.delta,
        }
    )

    const result = rpcRes as {
        success?: boolean
        error?: string
        id?: string
        sessions_total?: number
        sessions_used?: number
        sessions_remaining?: number
        status?: string
    } | null

    if (rpcError || !result?.success) {
        if (rpcError) {
            logDbError('consume_package_session_rpc_failed', rpcError.code)
        }
        return {
            success: false as const,
            error: getSafeRpcError(result?.error, 'Failed to update package session count'),
        }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'patient_package',
        resourceId: data.patient_package_id,
        metadata: {
            delta: data.delta,
            sessionsUsed: result.sessions_used ?? null,
            status: result.status ?? null,
        },
    })

    revalidatePath('/billing')
    return {
        success: true as const,
        data: {
            id: result.id ?? data.patient_package_id,
            sessions_total: Number(result.sessions_total ?? 0),
            sessions_used: Number(result.sessions_used ?? 0),
            sessions_remaining: Number(result.sessions_remaining ?? 0),
            status: (result.status ?? 'active') as PatientPackageStatus,
        },
    }
}

export async function createInsuranceClaim(raw: z.input<typeof createInsuranceClaimSchema>) {
    const guard = await requireClinicContext('billing:write')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = createInsuranceClaimSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid insurance claim details',
        }
    }

    const data = parsed.data
    const roundedClaimed = Number(data.claimed_amount.toFixed(2))
    if (!Number.isFinite(roundedClaimed) || roundedClaimed <= 0) {
        return { success: false as const, error: 'Claimed amount must be greater than zero' }
    }

    const patientCheck = guard.supabase
        .from('patients')
        .select('id')
        .eq('id', data.patient_id)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    const invoiceCheck = data.invoice_id
        ? guard.supabase
              .from('invoices')
              .select('id, patient_id')
              .eq('id', data.invoice_id)
              .eq('clinic_id', guard.ctx.clinicId)
              .maybeSingle()
        : Promise.resolve({ data: null, error: null })

    const [patientRes, invoiceRes] = await Promise.all([patientCheck, invoiceCheck])
    if (patientRes.error || invoiceRes.error) {
        logDbError('create_claim_lookup_failed', patientRes.error?.code ?? invoiceRes.error?.code)
        return { success: false as const, error: 'Failed to verify patient or invoice' }
    }
    if (!patientRes.data) {
        return { success: false as const, error: 'Patient not found in active hospital' }
    }
    if (data.invoice_id) {
        if (!invoiceRes.data || invoiceRes.data.patient_id !== data.patient_id) {
            return { success: false as const, error: 'Invoice not found for selected patient' }
        }
    }

    const submittedAt =
        data.status === 'submitted' || data.status === 'pre_auth' ? new Date().toISOString() : null

    const { data: inserted, error: insertError } = await guard.supabase
        .from('insurance_claims')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: patientRes.data.id,
            invoice_id: data.invoice_id ?? null,
            insurer_name: data.insurer_name,
            policy_number: data.policy_number || null,
            claim_reference: data.claim_reference || null,
            claimed_amount: roundedClaimed,
            approved_amount: 0,
            status: data.status,
            notes: data.notes || null,
            submitted_at: submittedAt,
        })
        .select('id')
        .single()

    if (insertError || !inserted) {
        logDbError('create_insurance_claim_failed', insertError?.code)
        return { success: false as const, error: 'Failed to create insurance claim' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'insurance_claim',
        resourceId: inserted.id,
        metadata: {
            patientId: patientRes.data.id,
            invoiceId: data.invoice_id ?? null,
            status: data.status,
            claimedAmount: roundedClaimed,
        },
    })

    revalidatePath('/billing')
    if (data.invoice_id) {
        revalidatePath(`/billing/${data.invoice_id}`)
    }
    return { success: true as const, id: inserted.id }
}

export async function updateInsuranceClaimStatus(
    raw: z.input<typeof updateInsuranceClaimStatusSchema>
) {
    const guard = await requireClinicContext('billing:write')
    if (!guard.ok) return { success: false as const, error: guard.error }

    const parsed = updateInsuranceClaimStatusSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid claim status update',
        }
    }

    const data = parsed.data
    const { data: existing, error: fetchError } = await guard.supabase
        .from('insurance_claims')
        .select('id, status, claimed_amount, approved_amount, invoice_id, submitted_at, settled_at')
        .eq('id', data.claim_id)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (fetchError) {
        logDbError('fetch_insurance_claim_failed', fetchError.code)
        return { success: false as const, error: 'Failed to load insurance claim' }
    }
    if (!existing) {
        return { success: false as const, error: 'Insurance claim not found' }
    }

    const currentStatus = existing.status as ClaimStatus
    const allowedNext = CLAIM_STATUS_TRANSITIONS[currentStatus] ?? []
    if (!allowedNext.includes(data.status)) {
        return { success: false as const, error: 'Invalid insurance claim status transition' }
    }

    const claimedAmount = Number(existing.claimed_amount ?? 0)
    let roundedApproved: number | undefined
    if (data.approved_amount !== undefined) {
        roundedApproved = Number(data.approved_amount.toFixed(2))
        if (!Number.isFinite(roundedApproved) || roundedApproved < 0) {
            return { success: false as const, error: 'Approved amount must be zero or greater' }
        }
        if (roundedApproved > claimedAmount) {
            return { success: false as const, error: 'Approved amount cannot exceed claimed amount' }
        }
    }

    const nowIso = new Date().toISOString()
    const payload: Record<string, string | number | null> = {
        status: data.status,
    }
    if (roundedApproved !== undefined) payload.approved_amount = roundedApproved
    if (data.claim_reference !== undefined) payload.claim_reference = data.claim_reference || null
    if (data.notes !== undefined) payload.notes = data.notes || null
    if ((data.status === 'submitted' || data.status === 'pre_auth') && !existing.submitted_at) {
        payload.submitted_at = nowIso
    }
    if (data.status === 'settled' && !existing.settled_at) {
        payload.settled_at = nowIso
    }

    const { data: updated, error: updateError } = await guard.supabase
        .from('insurance_claims')
        .update(payload)
        .eq('id', data.claim_id)
        .eq('clinic_id', guard.ctx.clinicId)
        .eq('status', currentStatus)
        .select('id')
        .maybeSingle()

    if (updateError) {
        logDbError('update_insurance_claim_failed', updateError.code)
        return { success: false as const, error: 'Failed to update insurance claim' }
    }
    if (!updated) {
        return {
            success: false as const,
            error: 'Claim status was updated concurrently; please refresh',
        }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'insurance_claim',
        resourceId: data.claim_id,
        metadata: {
            fromStatus: currentStatus,
            toStatus: data.status,
            approvedAmount: roundedApproved ?? null,
        },
    })

    revalidatePath('/billing')
    if (existing.invoice_id) {
        revalidatePath(`/billing/${existing.invoice_id}`)
    }
    return { success: true as const }
}
