export const SPECIALTY_KEYS = [
    'general_medicine',
    'dermatology',
    'dentistry',
    'pediatrics',
    'cardiology',
    'obgyn',
    'orthopedics',
    'ophthalmology',
    'ent',
    'psychiatry',
    'neurology',
    'physiotherapy',
    'endocrinology',
    'gastroenterology',
    'pulmonology',
    'urology_nephrology',
    'oncology',
    'general_surgery',
    'nutrition_dietetics',
    'custom',
] as const

export type SpecialtyKey = (typeof SPECIALTY_KEYS)[number]

export type DynamicFieldType =
    | 'text'
    | 'textarea'
    | 'number'
    | 'select'
    | 'multiselect'
    | 'date'
    | 'checkbox'
    | 'scale'

export interface DynamicFieldDef {
    key: string
    label: string
    type: DynamicFieldType
    placeholder?: string
    options?: string[]
    unit?: string
    min?: number
    max?: number
    required?: boolean
    helpText?: string
}

export interface DefaultCatalogSeed {
    name: string
    category: string
    duration_minutes: number
    default_cost: number
    code?: string
}

export interface DefaultConsentSeed {
    key: string
    title: string
    bodyTemplate: string
}

export interface DefaultRxTemplateSeed {
    template_name: string
    concern: string
    medicines: {
        medicine_name: string
        dosage: string
        frequency: string
        duration: string
        instructions?: string
    }[]
}

export type SpecialtyWidgetKey =
    | 'dermatology_body_map'
    | 'dental_odontogram'
    | 'pediatrics_growth_chart'
    | 'pediatrics_immunizations'
    | 'obgyn_antenatal_tracker'
    | 'ophthalmology_refraction'
    | 'cardiology_risk_card'
    | 'mental_health_scales'
    | 'joint_rom_map'
    | 'pulmonology_pft'
    | 'nutrition_macro_card'
    | 'oncology_staging_card'

export interface SpecialtyPackDefinition {
    key: SpecialtyKey
    label: string
    shortLabel: string
    description: string
    iconName: string
    accentColor: string
    terminology: {
        treatment: string
        concern: string
        gallery?: string
    }
    enabledNavModules: string[]
    defaultVitals: string[]
    patientIntakeFields: DynamicFieldDef[]
    encounterFields: DynamicFieldDef[]
    widgetKeys: SpecialtyWidgetKey[]
    defaultConsentTypes: DefaultConsentSeed[]
    defaultCatalogItems: DefaultCatalogSeed[]
    defaultRxTemplates: DefaultRxTemplateSeed[]
    aftercareTemplate: string
    confidentialByDefault?: boolean
}
