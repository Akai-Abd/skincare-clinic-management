'use server'

import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { formatDateInTimeZone } from '@/lib/utils'
import { logActionError } from '@/lib/observability/action-log'

const UUID_SCHEMA = z.string().uuid()

export async function searchClinicPatients(search: string) {
    const guard = await requireClinicContext('patients:read')
    if (!guard.ok) return []

    const safeQ = search.trim().replace(/[,%()]/g, '')
    let query = guard.supabase
        .from('patients')
        .select('id, full_name, patient_code, phone')
        .eq('clinic_id', guard.ctx.clinicId)
        .order('full_name', { ascending: true })
        .limit(20)

    if (safeQ) {
        query = query.or(`full_name.ilike.%${safeQ}%,patient_code.ilike.%${safeQ}%,phone.ilike.%${safeQ}%`)
    }

    const { data, error } = await query
    if (error) {
        logActionError('clinic_patients_search_failed', error)
        return []
    }
    return data ?? []
}

export async function getClinicPatientOption(patientId: string) {
    const guard = await requireClinicContext('patients:read')
    if (!guard.ok || !UUID_SCHEMA.safeParse(patientId).success) return null

    const { data, error } = await guard.supabase
        .from('patients')
        .select('id, full_name, patient_code, phone')
        .eq('id', patientId)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (error) {
        logActionError('clinic_patient_option_fetch_failed', error)
        return null
    }
    return data
}

export async function getClinicMedicines() {
    const guard = await requireClinicContext('patients:read')
    if (!guard.ok) return []

    const { data, error } = await guard.supabase
        .from('medicine_catalog')
        .select('*')
        .eq('clinic_id', guard.ctx.clinicId)
        .order('name', { ascending: true })
        .limit(200)

    if (error) {
        logActionError('clinic_medicines_fetch_failed', error)
        return []
    }
    return data ?? []
}

export async function getClinicTreatmentsForPatient(patientId: string) {
    const guard = await requireClinicContext('treatments:read')
    if (!guard.ok || !UUID_SCHEMA.safeParse(patientId).success) return []

    const { data, error } = await guard.supabase
        .from('treatments')
        .select('id, treatment_name')
        .eq('clinic_id', guard.ctx.clinicId)
        .eq('patient_id', patientId)
        .order('treatment_date', { ascending: false })
        .limit(100)

    if (error) {
        logActionError('patient_treatments_fetch_failed', error)
        return []
    }
    return data ?? []
}

export async function getClinicTemplateById(id: string) {
    const guard = await requireClinicContext('templates:manage')
    if (!guard.ok || !UUID_SCHEMA.safeParse(id).success) return null

    const { data, error } = await guard.supabase
        .from('prescription_templates')
        .select('*')
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (error) {
        logActionError('prescription_template_fetch_failed', error)
        return null
    }
    return data
}

export async function getClinicCatalogItemById(id: string) {
    const guard = await requireClinicContext('catalog:manage')
    if (!guard.ok || !UUID_SCHEMA.safeParse(id).success) return null

    const { data, error } = await guard.supabase
        .from('treatment_catalog')
        .select('*')
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (error) {
        logActionError('treatment_catalog_item_fetch_failed', error)
        return null
    }
    return data
}

export async function getClinicNotificationFeed() {
    const guard = await requireClinicContext('patients:read')
    if (!guard.ok) {
        return { appointments: [], treatments: [], lowStockMedicines: [] }
    }

    const tz = guard.ctx.clinic.timezone
    const todayDate = new Date()
    const tomorrowDate = new Date(todayDate.getTime() + 24 * 60 * 60 * 1000)
    const todayStr = formatDateInTimeZone(todayDate, tz)
    const tomorrowStr = formatDateInTimeZone(tomorrowDate, tz)

    const [aptsRes, txsRes, medsRes] = await Promise.all([
        guard.ctx.permissions.has('appointments:read')
            ? guard.supabase
                  .from('appointments')
                  .select('id, appointment_date, appointment_time, type, status, patients(full_name)')
                  .eq('clinic_id', guard.ctx.clinicId)
                  .in('appointment_date', [todayStr, tomorrowStr])
                  .order('appointment_date', { ascending: true })
                  .order('appointment_time', { ascending: true })
                  .limit(4)
            : Promise.resolve({ data: [], error: null }),
        guard.ctx.permissions.has('treatments:read')
            ? guard.supabase
                  .from('treatments')
                  .select('id, treatment_date, treatment_name, patient:patients(full_name)')
                  .eq('clinic_id', guard.ctx.clinicId)
                  .order('treatment_date', { ascending: false })
                  .limit(3)
            : Promise.resolve({ data: [], error: null }),
        guard.ctx.permissions.has('inventory:read')
            ? guard.supabase
                  .from('medicine_catalog')
                  .select('id, name, stock, min_stock_alert')
                  .eq('clinic_id', guard.ctx.clinicId)
                  .order('stock', { ascending: true })
                  .limit(100)
            : Promise.resolve({ data: [], error: null }),
    ])

    if (aptsRes.error) logActionError('notification_appointments_fetch_failed', aptsRes.error)
    if (txsRes.error) logActionError('notification_treatments_fetch_failed', txsRes.error)
    if (medsRes.error) logActionError('notification_medicines_fetch_failed', medsRes.error)

    const lowStockMedicines = (medsRes.data ?? []).filter(med => {
        const threshold = med.min_stock_alert ?? 10
        return (med.stock ?? 0) <= threshold
    })

    return {
        appointments: aptsRes.data ?? [],
        treatments: txsRes.data ?? [],
        lowStockMedicines,
    }
}
