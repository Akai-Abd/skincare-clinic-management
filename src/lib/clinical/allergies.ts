import type { SupabaseClient } from '@supabase/supabase-js'
import type { AllergyRecord } from '@/lib/clinical/safety'
import { logActionError } from '@/lib/observability/action-log'

/**
 * Fetches active structured allergies and legacy patients.allergies for a patient
 * scoped to clinicId. Fails closed on any database error so allergy safety gates
 * are never silently bypassed.
 */
export async function fetchActivePatientAllergies(
    supabase: SupabaseClient,
    clinicId: string,
    patientId: string
): Promise<{ ok: true; allergies: AllergyRecord[] } | { ok: false; error: string }> {
    const [structuredRes, patientRes] = await Promise.all([
        supabase
            .from('patient_allergies')
            .select('allergen, severity, status')
            .eq('patient_id', patientId)
            .eq('clinic_id', clinicId)
            .eq('status', 'active'),
        supabase
            .from('patients')
            .select('allergies')
            .eq('id', patientId)
            .eq('clinic_id', clinicId)
            .maybeSingle(),
    ])

    if (structuredRes.error || patientRes.error) {
        logActionError('patient_allergies_load_failed', structuredRes.error || patientRes.error)
        return {
            ok: false,
            error: 'Could not verify patient allergy records. Medication was not saved.',
        }
    }

    const allergyList: AllergyRecord[] = [...((structuredRes.data ?? []) as AllergyRecord[])]
    const rawLegacy = patientRes.data?.allergies
    if (rawLegacy) {
        const legacy = Array.isArray(rawLegacy)
            ? rawLegacy.map(item => String(item).trim()).filter(Boolean)
            : String(rawLegacy)
                  .split(',')
                  .map(s => s.trim())
                  .filter(Boolean)
        for (const allergen of legacy) {
            if (!allergyList.some(a => a.allergen.toLowerCase() === allergen.toLowerCase())) {
                allergyList.push({ allergen, severity: 'moderate', status: 'active' })
            }
        }
    }

    return { ok: true, allergies: allergyList }
}
