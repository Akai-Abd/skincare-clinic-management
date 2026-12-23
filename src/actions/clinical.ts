'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'
import { calculatePregnancyDates } from '@/lib/clinical/safety'

const ORDER_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
    ordered: ['sample_collected', 'resulted', 'cancelled'],
    sample_collected: ['resulted', 'cancelled'],
    resulted: ['reviewed'],
    reviewed: [],
    cancelled: [],
}

const RECALL_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
    pending: ['reminded', 'booked', 'completed', 'dismissed'],
    reminded: ['booked', 'completed', 'dismissed'],
    booked: ['completed', 'dismissed', 'pending'],
    completed: [],
    dismissed: ['pending'],
}

const orderStatusSchema = z.enum(['ordered', 'sample_collected', 'resulted', 'reviewed', 'cancelled'])
const recallStatusSchema = z.enum(['pending', 'reminded', 'booked', 'completed', 'dismissed'])

const vitalsSchema = z.object({
    patient_id: z.string().uuid(),
    encounter_id: z.string().uuid().optional().nullable(),
    systolic_bp: z.coerce.number().int().min(40).max(300).optional().nullable(),
    diastolic_bp: z.coerce.number().int().min(20).max(200).optional().nullable(),
    heart_rate: z.coerce.number().int().min(20).max(260).optional().nullable(),
    temperature_c: z.coerce.number().min(30).max(45).optional().nullable(),
    respiratory_rate: z.coerce.number().int().min(4).max(80).optional().nullable(),
    spo2: z.coerce.number().min(50).max(100).optional().nullable(),
    height_cm: z.coerce.number().min(20).max(260).optional().nullable(),
    weight_kg: z.coerce.number().min(0.3).max(400).optional().nullable(),
    blood_glucose_mg_dl: z.coerce.number().min(20).max(1000).optional().nullable(),
    pain_score: z.coerce.number().int().min(0).max(10).optional().nullable(),
    head_circumference_cm: z.coerce.number().min(15).max(80).optional().nullable(),
})

export async function recordVitals(raw: z.infer<typeof vitalsSchema>) {
    const guard = await requireClinicContext('vitals:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = vitalsSchema.safeParse(raw)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Invalid vitals' }

    const { error } = await guard.supabase.from('patient_vitals').insert({
        clinic_id: guard.ctx.clinicId,
        recorded_by: guard.ctx.userId,
        ...parsed.data,
    })

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'patient_vitals',
        resourceId: parsed.data.patient_id,
    })
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true }
}

const allergySchema = z.object({
    patient_id: z.string().uuid(),
    allergen: z.string().trim().min(1).max(120),
    category: z.enum(['drug', 'food', 'environmental', 'latex', 'other']).default('drug'),
    severity: z.enum(['mild', 'moderate', 'severe', 'life_threatening']).default('moderate'),
    reaction: z.string().trim().max(300).optional(),
})

export async function addAllergy(raw: z.infer<typeof allergySchema>) {
    const guard = await requireClinicContext('patients:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = allergySchema.safeParse(raw)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Invalid allergy' }

    const { error } = await guard.supabase.from('patient_allergies').insert({
        clinic_id: guard.ctx.clinicId,
        ...parsed.data,
        status: 'active',
        verified_by: guard.ctx.userId,
        verified_at: new Date().toISOString(),
    })

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'patient_allergy',
        resourceId: parsed.data.patient_id,
        metadata: { severity: parsed.data.severity },
    })
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true }
}

const conditionSchema = z.object({
    patient_id: z.string().uuid(),
    encounter_id: z.string().uuid().optional().nullable(),
    code_system: z.enum(['ICD-10', 'ICD-11', 'SNOMED', 'custom']).default('ICD-10'),
    code: z.string().trim().max(30).optional(),
    label: z.string().trim().min(1).max(200),
    clinical_status: z.enum(['active', 'remission', 'resolved']).default('active'),
    is_chronic: z.boolean().default(false),
    notes: z.string().max(1000).optional(),
})

export async function addCondition(raw: z.infer<typeof conditionSchema>) {
    const guard = await requireClinicContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = conditionSchema.safeParse(raw)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Invalid diagnosis' }

    const { error } = await guard.supabase.from('patient_conditions').insert({
        clinic_id: guard.ctx.clinicId,
        ...parsed.data,
    })

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'patient_condition',
        resourceId: parsed.data.patient_id,
    })
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true }
}

const orderSchema = z.object({
    patient_id: z.string().uuid(),
    encounter_id: z.string().uuid().optional().nullable(),
    order_type: z.enum(['lab', 'imaging', 'pathology', 'cardiology', 'other']).default('lab'),
    panel_name: z.string().trim().min(2).max(200),
    priority: z.enum(['routine', 'urgent', 'stat']).default('routine'),
    notes: z.string().max(1000).optional(),
})

export async function createDiagnosticOrder(raw: z.infer<typeof orderSchema>) {
    const guard = await requireClinicContext('orders:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = orderSchema.safeParse(raw)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Invalid order' }

    const { error } = await guard.supabase.from('diagnostic_orders').insert({
        clinic_id: guard.ctx.clinicId,
        ordered_by: guard.ctx.userId,
        ...parsed.data,
        status: 'ordered',
    })

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'diagnostic_order',
        resourceId: parsed.data.patient_id,
        metadata: { order_type: parsed.data.order_type, priority: parsed.data.priority },
    })
    revalidatePath('/orders')
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true }
}

export async function updateDiagnosticOrderStatus(
    orderId: string,
    status: 'ordered' | 'sample_collected' | 'resulted' | 'reviewed' | 'cancelled'
) {
    const guard = await requireClinicContext('orders:result')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(orderId)
    if (!parsedId.success) return { success: false, error: 'Invalid order ID' }

    const parsedStatus = orderStatusSchema.safeParse(status)
    if (!parsedStatus.success) return { success: false, error: 'Invalid order status' }

    const { data: current, error: fetchErr } = await guard.supabase
        .from('diagnostic_orders')
        .select('id, status')
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (fetchErr) return { success: false, error: fetchErr.message }
    if (!current) return { success: false, error: 'Diagnostic order not found' }

    if (current.status !== parsedStatus.data) {
        const allowed = ORDER_STATUS_TRANSITIONS[current.status] ?? []
        if (!allowed.includes(parsedStatus.data)) {
            return {
                success: false,
                error: `Cannot transition order from ${current.status} to ${parsedStatus.data}`,
            }
        }
    }

    const { error } = await guard.supabase
        .from('diagnostic_orders')
        .update({ status: parsedStatus.data })
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'diagnostic_order',
        resourceId: parsedId.data,
        metadata: { status: parsedStatus.data },
    })
    revalidatePath('/orders')
    return { success: true }
}

export async function createRecall(raw: {
    patient_id: string
    reason: string
    due_date: string
    notes?: string
}) {
    const guard = await requireClinicContext('appointments:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = z
        .object({
            patient_id: z.string().uuid(),
            reason: z.string().trim().min(2).max(200),
            due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            notes: z.string().max(1000).optional(),
        })
        .safeParse(raw)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Invalid recall' }

    const { error } = await guard.supabase.from('follow_up_recalls').insert({
        clinic_id: guard.ctx.clinicId,
        doctor_id: guard.ctx.userId,
        ...parsed.data,
        status: 'pending',
    })

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'follow_up_recall',
        resourceId: parsed.data.patient_id,
    })
    revalidatePath('/recalls')
    return { success: true }
}

export async function updateRecallStatus(
    recallId: string,
    status: 'pending' | 'reminded' | 'booked' | 'completed' | 'dismissed'
) {
    const guard = await requireClinicContext('appointments:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(recallId)
    if (!parsedId.success) return { success: false, error: 'Invalid recall ID' }

    const parsedStatus = recallStatusSchema.safeParse(status)
    if (!parsedStatus.success) return { success: false, error: 'Invalid recall status' }

    const { data: current, error: fetchErr } = await guard.supabase
        .from('follow_up_recalls')
        .select('id, status')
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (fetchErr) return { success: false, error: fetchErr.message }
    if (!current) return { success: false, error: 'Recall not found' }

    if (current.status !== parsedStatus.data) {
        const allowed = RECALL_STATUS_TRANSITIONS[current.status] ?? []
        if (!allowed.includes(parsedStatus.data)) {
            return {
                success: false,
                error: `Cannot transition recall from ${current.status} to ${parsedStatus.data}`,
            }
        }
    }

    const { error } = await guard.supabase
        .from('follow_up_recalls')
        .update({
            status: parsedStatus.data,
            ...(parsedStatus.data === 'reminded' ? { reminded_at: new Date().toISOString() } : {}),
        })
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'follow_up_recall',
        resourceId: parsedId.data,
        metadata: { status: parsedStatus.data },
    })
    revalidatePath('/recalls')
    return { success: true }
}

const dentalChartSchema = z.object({
    patient_id: z.string().uuid(),
    tooth_number: z.string().trim().regex(/^[1-8][1-8]$/, 'Invalid FDI tooth number'),
    surfaces: z.array(z.string().trim().min(1).max(20)).max(6),
    condition: z.string().trim().min(1).max(100),
    status: z.enum(['existing', 'planned', 'in_progress', 'completed']),
    notes: z.string().max(1000).optional(),
})

export async function saveDentalChartEntry(raw: z.infer<typeof dentalChartSchema>) {
    const guard = await requireClinicContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = dentalChartSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid dental chart entry' }
    }

    const { error } = await guard.supabase.from('dental_chart_entries').insert({
        clinic_id: guard.ctx.clinicId,
        patient_id: parsed.data.patient_id,
        tooth_number: parsed.data.tooth_number,
        surfaces: parsed.data.surfaces,
        condition: parsed.data.condition,
        status: parsed.data.status,
        notes: parsed.data.notes || null,
        updated_by: guard.ctx.userId,
    })

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'dental_chart_entry',
        resourceId: parsed.data.patient_id,
        metadata: { tooth_number: parsed.data.tooth_number, status: parsed.data.status },
    })
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true }
}

const immunizationSchema = z.object({
    patient_id: z.string().uuid(),
    vaccine_name: z.string().trim().min(1).max(150),
    dose_number: z.coerce.number().int().min(1).max(20).default(1),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    given_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.enum(['scheduled', 'administered', 'deferred', 'declined']),
    batch_number: z.string().trim().max(80).optional(),
})

export async function saveImmunization(raw: z.input<typeof immunizationSchema>) {
    const guard = await requireClinicContext('vitals:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = immunizationSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid immunization data' }
    }

    const { error } = await guard.supabase.from('immunizations').insert({
        clinic_id: guard.ctx.clinicId,
        patient_id: parsed.data.patient_id,
        vaccine_name: parsed.data.vaccine_name,
        dose_number: parsed.data.dose_number,
        due_date: parsed.data.due_date || null,
        given_date: parsed.data.given_date || null,
        status: parsed.data.status,
        batch_number: parsed.data.batch_number || null,
        administered_by: parsed.data.status === 'administered' ? guard.ctx.userId : null,
    })

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'immunization',
        resourceId: parsed.data.patient_id,
        metadata: { status: parsed.data.status },
    })
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true }
}

const pregnancySchema = z.object({
    patient_id: z.string().uuid(),
    lmp_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    gravidity: z.coerce.number().int().min(1).max(30),
    parity: z.coerce.number().int().min(0).max(30),
    abortions: z.coerce.number().int().min(0).max(30).default(0),
    living: z.coerce.number().int().min(0).max(30).default(0),
    high_risk: z.boolean().default(false),
})

export async function savePregnancy(raw: z.input<typeof pregnancySchema>) {
    const guard = await requireClinicContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = pregnancySchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid pregnancy record' }
    }

    const calc = calculatePregnancyDates(parsed.data.lmp_date)
    if (!calc) return { success: false, error: 'Invalid LMP date' }

    const { error } = await guard.supabase.from('pregnancies').insert({
        clinic_id: guard.ctx.clinicId,
        patient_id: parsed.data.patient_id,
        lmp_date: parsed.data.lmp_date,
        edd_date: calc.edd,
        gravidity: parsed.data.gravidity,
        parity: parsed.data.parity,
        abortions: parsed.data.abortions,
        living: parsed.data.living,
        high_risk: parsed.data.high_risk,
        outcome: 'ongoing',
    })

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'pregnancy',
        resourceId: parsed.data.patient_id,
    })
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true, edd: calc.edd }
}

const certificateSchema = z.object({
    patient_id: z.string().uuid(),
    certificate_type: z.enum(['sick_leave', 'fitness', 'immunization', 'discharge_summary', 'attendance', 'custom']),
    title: z.string().trim().min(2).max(200),
    body: z.string().trim().min(10).max(10000),
    valid_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

export async function issueMedicalCertificate(raw: z.infer<typeof certificateSchema>) {
    const guard = await requireClinicContext('encounters:sign')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = certificateSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid certificate details' }
    }

    const code = `CERT-${crypto.randomBytes(16).toString('hex').toUpperCase()}`
    const { data, error } = await guard.supabase
        .from('medical_certificates')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: parsed.data.patient_id,
            doctor_id: guard.ctx.userId,
            certificate_type: parsed.data.certificate_type,
            verification_code: code,
            title: parsed.data.title,
            body: parsed.data.body,
            valid_from: parsed.data.valid_from || null,
            valid_until: parsed.data.valid_until || null,
        })
        .select('id, verification_code')
        .single()

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'sign',
        resourceType: 'medical_certificate',
        resourceId: data.id,
    })
    return { success: true, ...data }
}

const REFERRAL_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
    draft: ['sent', 'cancelled'],
    sent: ['accepted', 'completed', 'cancelled'],
    accepted: ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
}

const referralStatusSchema = z.enum(['draft', 'sent', 'accepted', 'completed', 'cancelled'])

const codeSearchSchema = z.object({
    query: z.string().max(120).default(''),
    specialtyKey: z.string().trim().max(60).optional(),
})

function escapeIlikePattern(value: string): string {
    return value
        .replace(/\\/g, '\\\\')
        .replace(/%/g, '\\%')
        .replace(/_/g, '\\_')
        .replace(/[,()]/g, ' ')
        .trim()
}

export interface CodeCatalogItem {
    id: string
    code_system: string
    code: string
    label: string
    specialty_key: string | null
}

/**
 * Searches the shared ICD/procedure code catalog with escaped ILIKE matching (capped at 20 rows).
 */
export async function searchCodeCatalog(
    query: string,
    specialtyKey?: string
): Promise<
    | { success: true; items: CodeCatalogItem[] }
    | { success: false; error: string }
> {
    const guard = await requireClinicContext('encounters:read')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = codeSearchSchema.safeParse({ query: query ?? '', specialtyKey })
    if (!parsed.success) return { success: false, error: 'Invalid search query' }

    let dbQuery = guard.supabase
        .from('code_catalog')
        .select('id, code_system, code, label, specialty_key')
        .order('code', { ascending: true })
        .limit(20)

    if (parsed.data.specialtyKey) {
        dbQuery = dbQuery.eq('specialty_key', parsed.data.specialtyKey)
    }

    const safeQuery = escapeIlikePattern(parsed.data.query)
    if (safeQuery.length > 0) {
        dbQuery = dbQuery.or(`code.ilike.%${safeQuery}%,label.ilike.%${safeQuery}%`)
    }

    const { data, error } = await dbQuery
    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to search code catalog' }
    }

    return { success: true, items: (data ?? []) as CodeCatalogItem[] }
}

const referralSchema = z.object({
    patient_id: z.string().uuid(),
    encounter_id: z.string().uuid().optional().nullable(),
    direction: z.enum(['outgoing', 'incoming']).default('outgoing'),
    target_specialty: z.string().trim().min(2).max(120),
    target_doctor_or_facility: z.string().trim().min(2).max(200),
    urgency: z.enum(['routine', 'urgent', 'emergency']).default('routine'),
    reason: z.string().trim().min(3).max(2000),
    clinical_summary: z.string().trim().max(5000).optional().nullable(),
    status: z.enum(['draft', 'sent']).default('sent'),
})

export type ReferralInput = z.input<typeof referralSchema>

/**
 * Creates a specialist referral scoped to the active clinic and logs an audit event.
 */
export async function createReferral(
    raw: ReferralInput
): Promise<{ success: true; id: string } | { success: false; error: string }> {
    const guard = await requireClinicContext('encounters:sign')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = referralSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid referral details' }
    }

    const { data, error } = await guard.supabase
        .from('referrals')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: parsed.data.patient_id,
            encounter_id: parsed.data.encounter_id || null,
            from_doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            direction: parsed.data.direction,
            target_specialty: parsed.data.target_specialty,
            target_doctor_or_facility: parsed.data.target_doctor_or_facility,
            urgency: parsed.data.urgency,
            reason: parsed.data.reason,
            clinical_summary: parsed.data.clinical_summary || null,
            status: parsed.data.status,
        })
        .select('id')
        .single()

    if (error || !data) {
        if (error) console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'referral',
        resourceId: data.id,
        metadata: {
            direction: parsed.data.direction,
            urgency: parsed.data.urgency,
            status: parsed.data.status,
        },
    })

    revalidatePath(`/patients/${parsed.data.patient_id}`)
    if (parsed.data.encounter_id) {
        revalidatePath(`/encounters/${parsed.data.encounter_id}`)
    }
    return { success: true, id: data.id }
}

/**
 * Updates a referral's status while enforcing clinic scoping and valid lifecycle transitions.
 */
export async function updateReferralStatus(
    referralId: string,
    status: 'draft' | 'sent' | 'accepted' | 'completed' | 'cancelled'
): Promise<{ success: boolean; error?: string }> {
    const guard = await requireClinicContext('encounters:sign')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(referralId)
    if (!parsedId.success) return { success: false, error: 'Invalid referral ID' }

    const parsedStatus = referralStatusSchema.safeParse(status)
    if (!parsedStatus.success) return { success: false, error: 'Invalid referral status' }

    const { data: current, error: fetchErr } = await guard.supabase
        .from('referrals')
        .select('id, patient_id, status')
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (fetchErr) {
        console.error('Clinical database error:', fetchErr)
        return { success: false, error: 'Failed to load referral' }
    }
    if (!current) return { success: false, error: 'Referral not found' }

    if (current.status !== parsedStatus.data) {
        const allowed = REFERRAL_STATUS_TRANSITIONS[current.status] ?? []
        if (!allowed.includes(parsedStatus.data)) {
            return {
                success: false,
                error: `Cannot transition referral from ${current.status} to ${parsedStatus.data}`,
            }
        }
    }

    const { error } = await guard.supabase
        .from('referrals')
        .update({ status: parsedStatus.data })
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) {
        console.error('Clinical database error:', error)
        return { success: false, error: 'Failed to save clinical record' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'referral',
        resourceId: parsedId.data,
        metadata: { status: parsedStatus.data },
    })

    revalidatePath(`/patients/${current.patient_id}`)
    return { success: true }
}

export interface DentalChartRecord {
    id: string
    patient_id: string
    encounter_id: string | null
    tooth_number: string
    surfaces: string[]
    condition: string
    status: 'existing' | 'planned' | 'in_progress' | 'completed'
    notes: string | null
    updated_at: string
}

export interface ImmunizationRecord {
    id: string
    patient_id: string
    encounter_id: string | null
    vaccine_name: string
    dose_number: number
    due_date: string | null
    given_date: string | null
    status: 'scheduled' | 'administered' | 'deferred' | 'declined'
    batch_number: string | null
    manufacturer: string | null
    site: string | null
    route: string | null
    notes: string | null
    created_at: string
}

export interface PregnancyRecord {
    id: string
    patient_id: string
    lmp_date: string
    edd_date: string | null
    gravidity: number
    parity: number
    abortions: number
    living: number
    blood_group_partner: string | null
    high_risk: boolean
    risk_factors: string[]
    outcome: 'ongoing' | 'live_birth' | 'miscarriage' | 'ectopic' | 'stillbirth' | 'terminated' | null
    notes: string | null
    created_at: string
    updated_at: string
}

export interface MedicalCertificateRecord {
    id: string
    patient_id: string
    doctor_id: string | null
    certificate_type: 'sick_leave' | 'fitness' | 'immunization' | 'discharge_summary' | 'attendance' | 'custom'
    verification_code: string
    title: string
    body: string
    valid_from: string | null
    valid_until: string | null
    issued_at: string
}

export interface ReferralRecord {
    id: string
    patient_id: string
    encounter_id: string | null
    from_doctor_id: string | null
    direction: 'outgoing' | 'incoming'
    target_specialty: string
    target_doctor_or_facility: string
    urgency: 'routine' | 'urgent' | 'emergency'
    reason: string
    clinical_summary: string | null
    status: 'draft' | 'sent' | 'accepted' | 'completed' | 'cancelled'
    created_at: string
}

export type PatientClinicalRecordsResult =
    | {
          success: true
          dentalChart: DentalChartRecord[]
          immunizations: ImmunizationRecord[]
          pregnancies: PregnancyRecord[]
          certificates: MedicalCertificateRecord[]
          referrals: ReferralRecord[]
      }
    | {
          success: false
          error: string
      }

/**
 * Loads specialty clinical records (dental chart, immunizations, pregnancies, certificates, referrals) for a patient.
 */
export async function getPatientClinicalRecords(
    patientId: string
): Promise<PatientClinicalRecordsResult> {
    const guard = await requireClinicContext('encounters:read')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(patientId)
    if (!parsedId.success) return { success: false, error: 'Invalid patient ID' }

    const [dentalRes, immunizationsRes, pregnanciesRes, certificatesRes, referralsRes] = await Promise.all([
        guard.supabase
            .from('dental_chart_entries')
            .select('id, patient_id, encounter_id, tooth_number, surfaces, condition, status, notes, updated_at')
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('patient_id', parsedId.data)
            .order('updated_at', { ascending: false })
            .limit(100),
        guard.supabase
            .from('immunizations')
            .select('id, patient_id, encounter_id, vaccine_name, dose_number, due_date, given_date, status, batch_number, manufacturer, site, route, notes, created_at')
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('patient_id', parsedId.data)
            .order('created_at', { ascending: false })
            .limit(100),
        guard.supabase
            .from('pregnancies')
            .select('id, patient_id, lmp_date, edd_date, gravidity, parity, abortions, living, blood_group_partner, high_risk, risk_factors, outcome, notes, created_at, updated_at')
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('patient_id', parsedId.data)
            .order('created_at', { ascending: false })
            .limit(50),
        guard.supabase
            .from('medical_certificates')
            .select('id, patient_id, doctor_id, certificate_type, verification_code, title, body, valid_from, valid_until, issued_at')
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('patient_id', parsedId.data)
            .order('issued_at', { ascending: false })
            .limit(100),
        guard.supabase
            .from('referrals')
            .select('id, patient_id, encounter_id, from_doctor_id, direction, target_specialty, target_doctor_or_facility, urgency, reason, clinical_summary, status, created_at')
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('patient_id', parsedId.data)
            .order('created_at', { ascending: false })
            .limit(100),
    ])

    if (
        dentalRes.error ||
        immunizationsRes.error ||
        pregnanciesRes.error ||
        certificatesRes.error ||
        referralsRes.error
    ) {
        console.error('Clinical database error:', {
            dental: dentalRes.error?.code,
            immunizations: immunizationsRes.error?.code,
            pregnancies: pregnanciesRes.error?.code,
            certificates: certificatesRes.error?.code,
            referrals: referralsRes.error?.code,
        })
        return { success: false, error: 'Failed to load clinical records' }
    }

    return {
        success: true,
        dentalChart: (dentalRes.data ?? []) as DentalChartRecord[],
        immunizations: (immunizationsRes.data ?? []) as ImmunizationRecord[],
        pregnancies: (pregnanciesRes.data ?? []) as PregnancyRecord[],
        certificates: (certificatesRes.data ?? []) as MedicalCertificateRecord[],
        referrals: (referralsRes.data ?? []) as ReferralRecord[],
    }
}
