import { PRIMARY_SPECIALTY_PACKS } from './packs-primary.ts'
import { SPECIALIST_SPECIALTY_PACKS } from './packs-specialist.ts'
import type {
    DynamicFieldDef,
    SpecialtyKey,
    SpecialtyPackDefinition,
    SpecialtyWidgetKey,
} from './types.ts'

export const ALL_SPECIALTY_PACKS: SpecialtyPackDefinition[] = [
    ...PRIMARY_SPECIALTY_PACKS,
    ...SPECIALIST_SPECIALTY_PACKS,
]

export const SPECIALTY_PACK_MAP: Record<SpecialtyKey, SpecialtyPackDefinition> =
    ALL_SPECIALTY_PACKS.reduce(
        (acc, pack) => {
            acc[pack.key] = pack
            return acc
        },
        {} as Record<SpecialtyKey, SpecialtyPackDefinition>
    )

export function isSpecialtyKey(value: string): value is SpecialtyKey {
    return Object.prototype.hasOwnProperty.call(SPECIALTY_PACK_MAP, value)
}

export function getSpecialtyPack(key?: string | null): SpecialtyPackDefinition {
    if (key && isSpecialtyKey(key)) return SPECIALTY_PACK_MAP[key]
    return SPECIALTY_PACK_MAP.general_medicine
}

export interface MergedSpecialtyConfig {
    keys: SpecialtyKey[]
    primary: SpecialtyPackDefinition
    enabledNavModules: Set<string>
    defaultVitals: string[]
    patientIntakeFields: DynamicFieldDef[]
    encounterFields: DynamicFieldDef[]
    widgetKeys: SpecialtyWidgetKey[]
    confidentialByDefault: boolean
}

function dedupeFields(fields: DynamicFieldDef[]): DynamicFieldDef[] {
    const seen = new Set<string>()
    const out: DynamicFieldDef[] = []
    for (const f of fields) {
        if (!seen.has(f.key)) {
            seen.add(f.key)
            out.push(f)
        }
    }
    return out
}

/**
 * Merges configuration across 1 or more specialties (multi-specialty doctor or polyclinic).
 */
export function getMergedSpecialtyConfig(rawKeys?: string[] | null): MergedSpecialtyConfig {
    const validKeys: SpecialtyKey[] = (rawKeys ?? []).filter(isSpecialtyKey)
    const keys: SpecialtyKey[] = validKeys.length > 0 ? validKeys : ['general_medicine']
    const packs = keys.map(k => SPECIALTY_PACK_MAP[k])
    const primary = packs[0]

    const enabledNavModules = new Set<string>()
    const vitals = new Set<string>()
    const widgets = new Set<SpecialtyWidgetKey>()
    const intake: DynamicFieldDef[] = []
    const encounter: DynamicFieldDef[] = []
    let confidentialByDefault = false

    for (const pack of packs) {
        pack.enabledNavModules.forEach(m => enabledNavModules.add(m))
        pack.defaultVitals.forEach(v => vitals.add(v))
        pack.widgetKeys.forEach(w => widgets.add(w))
        intake.push(...pack.patientIntakeFields)
        encounter.push(...pack.encounterFields)
        if (pack.confidentialByDefault) confidentialByDefault = true
    }

    return {
        keys,
        primary,
        enabledNavModules,
        defaultVitals: Array.from(vitals),
        patientIntakeFields: dedupeFields(intake),
        encounterFields: dedupeFields(encounter),
        widgetKeys: Array.from(widgets),
        confidentialByDefault,
    }
}

/** Validates dynamic JSONB specialty fields against pack definitions (lightweight, zero extra deps). */
export function validateDynamicFieldValues(
    fields: DynamicFieldDef[],
    values: Record<string, unknown>
): { valid: boolean; errors: Record<string, string> } {
    const errors: Record<string, string> = {}
    for (const field of fields) {
        const val = values[field.key]
        const empty = val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0)
        if (field.required && empty) {
            errors[field.key] = `${field.label} is required`
            continue
        }
        if (empty) continue
        if ((field.type === 'number' || field.type === 'scale') && val !== '') {
            const num = Number(val)
            if (Number.isNaN(num)) {
                errors[field.key] = `${field.label} must be a number`
            } else {
                if (field.min !== undefined && num < field.min) {
                    errors[field.key] = `${field.label} must be at least ${field.min}`
                }
                if (field.max !== undefined && num > field.max) {
                    errors[field.key] = `${field.label} must be at most ${field.max}`
                }
            }
        }
        if (field.type === 'select' && field.options && !field.options.includes(String(val))) {
            errors[field.key] = `${field.label} has an invalid option`
        }
    }
    return { valid: Object.keys(errors).length === 0, errors }
}
