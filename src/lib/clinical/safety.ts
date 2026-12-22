/**
 * Clinical Safety Engine
 * Pure, testable guards for drug-allergy cross-reactivity and appointment overlap prevention.
 */

export interface AllergyRecord {
    allergen: string
    severity: 'mild' | 'moderate' | 'severe' | 'life_threatening'
    status?: string
}

export interface AllergyConflict {
    medicineName: string
    allergen: string
    severity: AllergyRecord['severity']
    reason: string
}

const DRUG_CLASS_ALIASES: Record<string, string[]> = {
    penicillin: ['amoxicillin', 'ampicillin', 'augmentin', 'amox', 'piperacillin', 'cloxacillin', 'penicillin'],
    sulfa: ['sulfamethoxazole', 'co-trimoxazole', 'cotrimoxazole', 'bactrim', 'sulfasalazine', 'sulfa'],
    nsaid: ['ibuprofen', 'diclofenac', 'aceclofenac', 'naproxen', 'aspirin', 'ketorolac', 'mefenamic', 'piroxicam'],
    aspirin: ['aspirin', 'ecosprin', 'salicylate'],
    cephalosporin: ['cefixime', 'ceftriaxone', 'cefuroxime', 'cephalexin', 'cefpodoxime'],
    fluoroquinolone: ['ciprofloxacin', 'ofloxacin', 'levofloxacin', 'moxifloxacin'],
    macrolide: ['azithromycin', 'clarithromycin', 'erythromycin'],
    paracetamol: ['paracetamol', 'acetaminophen', 'dolo', 'calpol', 'crocin'],
}

export function checkAllergyConflicts(
    allergies: AllergyRecord[],
    medicineNames: string[]
): AllergyConflict[] {
    const activeAllergies = allergies.filter(a => !a.status || a.status === 'active')
    const conflicts: AllergyConflict[] = []

    for (const rawMed of medicineNames) {
        const med = rawMed.trim().toLowerCase()
        if (!med) continue

        for (const allergy of activeAllergies) {
            const allergen = allergy.allergen.trim().toLowerCase()
            if (!allergen) continue

            if (med.includes(allergen) || allergen.includes(med)) {
                conflicts.push({
                    medicineName: rawMed,
                    allergen: allergy.allergen,
                    severity: allergy.severity,
                    reason: `Direct match with documented ${allergy.allergen} allergy`,
                })
                continue
            }

            // Check drug class cross-reactivity
            for (const [drugClass, members] of Object.entries(DRUG_CLASS_ALIASES)) {
                const allergyMatchesClass =
                    allergen.includes(drugClass) || members.some(m => allergen.includes(m))
                const medMatchesClass = members.some(m => med.includes(m))
                if (allergyMatchesClass && medMatchesClass) {
                    conflicts.push({
                        medicineName: rawMed,
                        allergen: allergy.allergen,
                        severity: allergy.severity,
                        reason: `Potential ${drugClass} cross-reactivity with ${allergy.allergen} allergy`,
                    })
                    break
                }
            }
        }
    }

    return conflicts
}

export interface TimeSlot {
    id?: string
    appointment_time: string // 'HH:MM' or 'HH:MM:SS'
    duration?: number | null // minutes
    status?: string | null
}

function parseTimeToMinutes(timeStr: string): number {
    const [hStr, mStr] = timeStr.split(':')
    const hours = Number(hStr)
    const mins = Number(mStr)
    if (!Number.isFinite(hours) || !Number.isFinite(mins)) return -1
    return hours * 60 + mins
}

/**
 * Returns the conflicting appointment slot if [proposedTime, proposedTime + duration)
 * overlaps any active (non-cancelled/non-no-show) appointment on the same date.
 */
export function findOverlappingAppointment(
    existingSlots: TimeSlot[],
    proposedTime: string,
    proposedDurationMinutes = 30,
    excludeId?: string
): TimeSlot | null {
    const startA = parseTimeToMinutes(proposedTime)
    if (startA < 0) return null
    const durA = Math.max(5, Number(proposedDurationMinutes) || 30)
    const endA = startA + durA

    for (const slot of existingSlots) {
        if (excludeId && slot.id === excludeId) continue
        if (slot.status === 'cancelled' || slot.status === 'no-show') continue

        const startB = parseTimeToMinutes(slot.appointment_time)
        if (startB < 0) continue
        const endB = startB + Math.max(5, Number(slot.duration) || 30)

        if (startA < endB && startB < endA) {
            return slot
        }
    }

    return null
}

/** Auto-calculates BMI from height (cm) and weight (kg). */
export function calculateBMI(heightCm?: number | null, weightKg?: number | null): number | null {
    if (!heightCm || !weightKg || heightCm <= 0 || weightKg <= 0) return null
    const meters = heightCm / 100
    return Number((weightKg / (meters * meters)).toFixed(2))
}

/** Auto-calculates Estimated Due Date (Naegele's Rule: LMP + 280 days) and gestational age. */
export function calculatePregnancyDates(lmpDateStr: string, referenceDate: Date = new Date()): {
    edd: string
    gestationalWeeks: number
    gestationalDays: number
    trimester: 1 | 2 | 3
} | null {
    const lmp = new Date(`${lmpDateStr}T00:00:00Z`)
    if (Number.isNaN(lmp.getTime())) return null
    const eddDate = new Date(lmp.getTime() + 280 * 24 * 60 * 60 * 1000)
    const diffDays = Math.max(0, Math.floor((referenceDate.getTime() - lmp.getTime()) / (24 * 60 * 60 * 1000)))
    const weeks = Math.floor(diffDays / 7)
    const days = diffDays % 7
    const trimester: 1 | 2 | 3 = weeks < 13 ? 1 : weeks < 27 ? 2 : 3
    return {
        edd: eddDate.toISOString().slice(0, 10),
        gestationalWeeks: weeks,
        gestationalDays: days,
        trimester,
    }
}

/** Scores PHQ-9 (0-27) depression severity. */
export function scorePHQ9(responses: number[]): { total: number; severity: string } {
    const total = responses.slice(0, 9).reduce((sum, v) => sum + Math.min(3, Math.max(0, Number(v) || 0)), 0)
    if (total <= 4) return { total, severity: 'Minimal' }
    if (total <= 9) return { total, severity: 'Mild' }
    if (total <= 14) return { total, severity: 'Moderate' }
    if (total <= 19) return { total, severity: 'Moderately Severe' }
    return { total, severity: 'Severe' }
}

/** Scores GAD-7 (0-21) anxiety severity. */
export function scoreGAD7(responses: number[]): { total: number; severity: string } {
    const total = responses.slice(0, 7).reduce((sum, v) => sum + Math.min(3, Math.max(0, Number(v) || 0)), 0)
    if (total <= 4) return { total, severity: 'Minimal' }
    if (total <= 9) return { total, severity: 'Mild' }
    if (total <= 14) return { total, severity: 'Moderate' }
    return { total, severity: 'Severe' }
}
