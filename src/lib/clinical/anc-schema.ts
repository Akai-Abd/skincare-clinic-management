import { z } from 'zod'

export const ANC_VISITS_LIMIT = 100

export const GESTATIONAL_WEEKS_MIN = 0
export const GESTATIONAL_WEEKS_MAX = 45

export const WEIGHT_KG_MIN = 20
export const WEIGHT_KG_MAX = 300

export const FUNDAL_HEIGHT_CM_MIN = 0
export const FUNDAL_HEIGHT_CM_MAX = 60

export const FETAL_HEART_RATE_MIN = 60
export const FETAL_HEART_RATE_MAX = 240

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/

export function isValidIsoDate(value: string): boolean {
    if (!ISO_DATE_REGEX.test(value)) return false
    const [yearStr, monthStr, dayStr] = value.split('-')
    const year = Number(yearStr)
    const month = Number(monthStr)
    const day = Number(dayStr)
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
        return false
    }
    const utcDate = new Date(Date.UTC(year, month - 1, day))
    return (
        utcDate.getUTCFullYear() === year &&
        utcDate.getUTCMonth() === month - 1 &&
        utcDate.getUTCDate() === day
    )
}

const isoDateSchema = z
    .string()
    .trim()
    .refine(isValidIsoDate, 'Enter a valid date in YYYY-MM-DD format')

function optionalFiniteNumber(min: number, max: number, label: string) {
    return z
        .number()
        .refine((n) => Number.isFinite(n), `${label} must be a finite number`)
        .refine((n) => n >= min && n <= max, `${label} must be between ${min} and ${max}`)
        .optional()
        .nullable()
}

function optionalTrimmedText(max: number, label: string) {
    return z
        .string()
        .trim()
        .max(max, `${label} must be ${max} characters or fewer`)
        .optional()
        .nullable()
        .transform((val) => val || null)
}

export const pregnancyIdSchema = z.string().uuid('Invalid pregnancy ID')

export const saveAncVisitSchema = z.object({
    pregnancy_id: z.string().uuid('Invalid pregnancy ID'),
    patient_id: z.string().uuid('Invalid patient ID'),
    visit_date: isoDateSchema,
    gestational_weeks: optionalFiniteNumber(
        GESTATIONAL_WEEKS_MIN,
        GESTATIONAL_WEEKS_MAX,
        'Gestational weeks'
    ),
    weight_kg: optionalFiniteNumber(WEIGHT_KG_MIN, WEIGHT_KG_MAX, 'Weight (kg)'),
    bp: optionalTrimmedText(30, 'Blood pressure'),
    fundal_height_cm: optionalFiniteNumber(
        FUNDAL_HEIGHT_CM_MIN,
        FUNDAL_HEIGHT_CM_MAX,
        'Fundal height (cm)'
    ),
    fetal_heart_rate: z
        .number()
        .refine((n) => Number.isFinite(n), 'Fetal heart rate must be a finite number')
        .int('Fetal heart rate must be a whole number')
        .refine(
            (n) => n >= FETAL_HEART_RATE_MIN && n <= FETAL_HEART_RATE_MAX,
            `Fetal heart rate must be between ${FETAL_HEART_RATE_MIN} and ${FETAL_HEART_RATE_MAX} bpm`
        )
        .optional()
        .nullable(),
    presentation: optionalTrimmedText(100, 'Presentation'),
    urine_protein: optionalTrimmedText(50, 'Urine protein'),
    notes: optionalTrimmedText(2000, 'Notes'),
    next_visit_date: isoDateSchema.optional().nullable().transform((val) => val ?? null),
})

export type SaveAncVisitInput = z.input<typeof saveAncVisitSchema>

export interface AncVisitRecord {
    id: string
    clinic_id: string
    pregnancy_id: string
    patient_id: string
    visit_date: string
    gestational_weeks: number | null
    weight_kg: number | null
    bp: string | null
    fundal_height_cm: number | null
    fetal_heart_rate: number | null
    presentation: string | null
    urine_protein: string | null
    notes: string | null
    next_visit_date: string | null
    created_at: string
}
