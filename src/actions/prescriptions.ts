'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { checkAllergyConflicts, type AllergyRecord } from '@/lib/clinical/safety'
import { logAuditEvent } from '@/lib/audit'

const prescriptionItemSchema = z.object({
    medicine_id: z.string().uuid().optional().or(z.literal('')),
    medicine_name: z.string().trim().min(1, 'Medicine name is required'),
    dosage: z.string().trim().min(1, 'Dosage is required'),
    frequency: z.string().trim().min(1, 'Frequency is required'),
    duration: z.string().trim().min(1, 'Duration is required'),
    route: z.string().optional(),
    timing: z.array(z.string()).optional(),
    quantity: z.string().optional(),
    instructions: z.string().optional(),
    allergy_override_reason: z.string().optional(),
})

const createPrescriptionSchema = z.object({
    patient_id: z.string().uuid(),
    appointment_id: z.string().uuid().optional().nullable(),
    encounter_id: z.string().uuid().optional().nullable(),
    notes: z.string().max(4000).optional(),
    diagnosis_summary: z.string().max(1000).optional(),
    follow_up_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    items: z.array(prescriptionItemSchema).min(1, 'Add at least one medicine'),
    allergy_override_reason: z.string().max(500).optional(),
})

export async function createPrescriptionAtomic(raw: z.infer<typeof createPrescriptionSchema>) {
    const guard = await requireClinicContext('prescriptions:issue')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = createPrescriptionSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid prescription' }
    }

    const input = parsed.data

    // Fetch structured active allergies + legacy patients.allergies string/array
    const [{ data: structuredAllergies }, { data: patientRow }] = await Promise.all([
        guard.supabase
            .from('patient_allergies')
            .select('allergen, severity, status')
            .eq('patient_id', input.patient_id)
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('status', 'active'),
        guard.supabase
            .from('patients')
            .select('allergies')
            .eq('id', input.patient_id)
            .eq('clinic_id', guard.ctx.clinicId)
            .maybeSingle(),
    ])

    const allergyList: AllergyRecord[] = [
        ...((structuredAllergies ?? []) as AllergyRecord[]),
    ]
    if (patientRow?.allergies) {
        const legacy = Array.isArray(patientRow.allergies)
            ? patientRow.allergies
            : String(patientRow.allergies)
                  .split(',')
                  .map(s => s.trim())
                  .filter(Boolean)
        for (const allergen of legacy) {
            if (!allergyList.some(a => a.allergen.toLowerCase() === allergen.toLowerCase())) {
                allergyList.push({ allergen, severity: 'moderate', status: 'active' })
            }
        }
    }

    const conflicts = checkAllergyConflicts(
        allergyList,
        input.items.map(i => i.medicine_name)
    )
    const severeConflicts = conflicts.filter(
        c => c.severity === 'severe' || c.severity === 'life_threatening'
    )
    if (severeConflicts.length > 0 && !input.allergy_override_reason?.trim()) {
        return {
            success: false,
            error: `Blocking allergy conflict: ${severeConflicts[0].medicineName} (${severeConflicts[0].reason}). Document an override reason to proceed.`,
            allergyConflicts: conflicts,
        }
    }

    const verificationCode = `RX-${crypto.randomBytes(16).toString('hex').toUpperCase()}`
    const itemsWithOverride = input.items.map(item => ({
        ...item,
        allergy_override_reason:
            conflicts.some(c => c.medicineName === item.medicine_name)
                ? input.allergy_override_reason || item.allergy_override_reason || ''
                : '',
    }))

    const { data: prescriptionId, error } = await guard.supabase.rpc(
        'create_prescription_atomic',
        {
            p_clinic_id: guard.ctx.clinicId,
            p_patient_id: input.patient_id,
            p_doctor_id: guard.ctx.userId,
            p_appointment_id: input.appointment_id || null,
            p_encounter_id: input.encounter_id || null,
            p_notes: input.notes || null,
            p_diagnosis_summary: input.diagnosis_summary || null,
            p_follow_up_date: input.follow_up_date || null,
            p_verification_code: verificationCode,
            p_items: itemsWithOverride,
        }
    )

    if (error || !prescriptionId) {
        console.error('Error creating prescription:', error)
        return { success: false, error: 'Failed to save prescription' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: conflicts.length > 0 ? 'override' : 'create',
        resourceType: 'prescription',
        resourceId: String(prescriptionId),
        metadata: { conflictCount: conflicts.length },
    })

    revalidatePath(`/patients/${input.patient_id}`)
    return {
        success: true,
        id: String(prescriptionId),
        verificationCode,
        allergyConflicts: conflicts,
    }
}
