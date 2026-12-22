'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'
import { calculatePregnancyDates } from '@/lib/clinical/safety'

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

    if (error) return { success: false, error: error.message }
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

    if (error) return { success: false, error: error.message }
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

    if (error) return { success: false, error: error.message }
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

    if (error) return { success: false, error: error.message }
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

    const { error } = await guard.supabase
        .from('diagnostic_orders')
        .update({ status })
        .eq('id', orderId)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) return { success: false, error: error.message }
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

    if (error) return { success: false, error: error.message }
    revalidatePath('/recalls')
    return { success: true }
}

export async function updateRecallStatus(
    recallId: string,
    status: 'pending' | 'reminded' | 'booked' | 'completed' | 'dismissed'
) {
    const guard = await requireClinicContext('appointments:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const { error } = await guard.supabase
        .from('follow_up_recalls')
        .update({
            status,
            ...(status === 'reminded' ? { reminded_at: new Date().toISOString() } : {}),
        })
        .eq('id', recallId)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) return { success: false, error: error.message }
    revalidatePath('/recalls')
    return { success: true }
}

export async function saveDentalChartEntry(raw: {
    patient_id: string
    tooth_number: string
    surfaces: string[]
    condition: string
    status: 'existing' | 'planned' | 'in_progress' | 'completed'
    notes?: string
}) {
    const guard = await requireClinicContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const { error } = await guard.supabase.from('dental_chart_entries').insert({
        clinic_id: guard.ctx.clinicId,
        patient_id: raw.patient_id,
        tooth_number: raw.tooth_number,
        surfaces: raw.surfaces,
        condition: raw.condition,
        status: raw.status,
        notes: raw.notes || null,
        updated_by: guard.ctx.userId,
    })

    if (error) return { success: false, error: error.message }
    revalidatePath(`/patients/${raw.patient_id}`)
    return { success: true }
}

export async function saveImmunization(raw: {
    patient_id: string
    vaccine_name: string
    dose_number: number
    due_date?: string
    given_date?: string
    status: 'scheduled' | 'administered' | 'deferred' | 'declined'
    batch_number?: string
}) {
    const guard = await requireClinicContext('vitals:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const { error } = await guard.supabase.from('immunizations').insert({
        clinic_id: guard.ctx.clinicId,
        patient_id: raw.patient_id,
        vaccine_name: raw.vaccine_name,
        dose_number: raw.dose_number || 1,
        due_date: raw.due_date || null,
        given_date: raw.given_date || null,
        status: raw.status,
        batch_number: raw.batch_number || null,
        administered_by: raw.status === 'administered' ? guard.ctx.userId : null,
    })

    if (error) return { success: false, error: error.message }
    revalidatePath(`/patients/${raw.patient_id}`)
    return { success: true }
}

export async function savePregnancy(raw: {
    patient_id: string
    lmp_date: string
    gravidity: number
    parity: number
    abortions?: number
    living?: number
    high_risk?: boolean
}) {
    const guard = await requireClinicContext('encounters:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const calc = calculatePregnancyDates(raw.lmp_date)
    if (!calc) return { success: false, error: 'Invalid LMP date' }

    const { error } = await guard.supabase.from('pregnancies').insert({
        clinic_id: guard.ctx.clinicId,
        patient_id: raw.patient_id,
        lmp_date: raw.lmp_date,
        edd_date: calc.edd,
        gravidity: raw.gravidity,
        parity: raw.parity,
        abortions: raw.abortions ?? 0,
        living: raw.living ?? 0,
        high_risk: Boolean(raw.high_risk),
        outcome: 'ongoing',
    })

    if (error) return { success: false, error: error.message }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'pregnancy',
        resourceId: raw.patient_id,
    })
    revalidatePath(`/patients/${raw.patient_id}`)
    return { success: true, edd: calc.edd }
}

export async function issueMedicalCertificate(raw: {
    patient_id: string
    certificate_type: 'sick_leave' | 'fitness' | 'immunization' | 'discharge_summary' | 'attendance' | 'custom'
    title: string
    body: string
    valid_from?: string
    valid_until?: string
}) {
    const guard = await requireClinicContext('encounters:sign')
    if (!guard.ok) return { success: false, error: guard.error }

    const code = `CERT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
    const { data, error } = await guard.supabase
        .from('medical_certificates')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: raw.patient_id,
            doctor_id: guard.ctx.userId,
            certificate_type: raw.certificate_type,
            verification_code: code,
            title: raw.title,
            body: raw.body,
            valid_from: raw.valid_from || null,
            valid_until: raw.valid_until || null,
        })
        .select('id, verification_code')
        .single()

    if (error) return { success: false, error: error.message }
    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'sign',
        resourceType: 'medical_certificate',
        resourceId: data.id,
    })
    return { success: true, ...data }
}
