import { z } from 'zod'
import type { DynamicFieldDef, DynamicFieldType } from '../specialties/types.ts'

export const CUSTOM_FORM_LIMIT = 100
export const MAX_CUSTOM_FORM_FIELDS = 40
export const MAX_CUSTOM_FORM_OPTIONS = 50

export const CUSTOM_FORM_FIELD_TYPES = [
    'text',
    'textarea',
    'number',
    'select',
    'multiselect',
    'date',
    'checkbox',
    'scale',
] as const satisfies readonly DynamicFieldType[]

export type CustomFormFieldType = (typeof CUSTOM_FORM_FIELD_TYPES)[number]

export const CUSTOM_FORM_SCOPES = ['patient', 'encounter'] as const
export type CustomFormScope = (typeof CUSTOM_FORM_SCOPES)[number]

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const SAFE_FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,49}$/
const SAFE_SPECIALTY_KEY_REGEX = /^[a-z][a-z0-9_]{0,63}$/
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUnsafeObjectKey(key: string): boolean {
    return UNSAFE_OBJECT_KEYS.has(key)
}

export function isSafeFormKey(key: string): boolean {
    return !UNSAFE_OBJECT_KEYS.has(key) && SAFE_FIELD_KEY_REGEX.test(key)
}

function isSafeSpecialtyKey(key: string): boolean {
    return !UNSAFE_OBJECT_KEYS.has(key) && SAFE_SPECIALTY_KEY_REGEX.test(key)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const optionalTrimmedString = (max: number, label: string) =>
    z
        .string()
        .trim()
        .max(max, `${label} must be ${max} characters or fewer`)
        .optional()
        .transform((val) => (val ? val : undefined))

const optionalFiniteNumber = (label: string) =>
    z
        .number()
        .refine((n) => Number.isFinite(n), `${label} must be a finite number`)
        .optional()

export const customFormFieldSchema = z
    .object({
        key: z
            .string()
            .trim()
            .refine((k) => !UNSAFE_OBJECT_KEYS.has(k), 'Unsafe field key is not allowed')
            .refine(
                (k) => SAFE_FIELD_KEY_REGEX.test(k),
                'Field key must start with a lowercase letter and use only lowercase letters, numbers, and underscores (max 50 chars)'
            ),
        label: z
            .string()
            .trim()
            .min(1, 'Field label is required')
            .max(100, 'Field label must be 100 characters or fewer'),
        type: z.enum(CUSTOM_FORM_FIELD_TYPES),
        placeholder: optionalTrimmedString(160, 'Placeholder'),
        options: z
            .array(
                z
                    .string()
                    .trim()
                    .min(1, 'Options cannot be empty')
                    .max(120, 'Option must be 120 characters or fewer')
            )
            .max(MAX_CUSTOM_FORM_OPTIONS, `A field cannot have more than ${MAX_CUSTOM_FORM_OPTIONS} options`)
            .optional(),
        unit: optionalTrimmedString(30, 'Unit'),
        min: optionalFiniteNumber('Minimum value'),
        max: optionalFiniteNumber('Maximum value'),
        required: z.boolean().optional(),
        helpText: optionalTrimmedString(240, 'Help text'),
    })
    .superRefine((field, ctx) => {
        if (field.type === 'select' || field.type === 'multiselect') {
            if (!field.options || field.options.length === 0) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['options'],
                    message: `${field.label} requires at least one non-empty option`,
                })
            } else {
                const seen = new Set<string>()
                for (let i = 0; i < field.options.length; i += 1) {
                    const opt = field.options[i]
                    if (seen.has(opt)) {
                        ctx.addIssue({
                            code: 'custom',
                            path: ['options', i],
                            message: `Duplicate option "${opt}" in ${field.label}`,
                        })
                    }
                    seen.add(opt)
                }
            }
        }
        if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
            ctx.addIssue({
                code: 'custom',
                path: ['max'],
                message: 'Maximum value must be greater than or equal to minimum value',
            })
        }
    })

export const saveCustomFormDefinitionSchema = z
    .object({
        id: z.string().uuid('Invalid form ID').optional().nullable(),
        specialty_key: z
            .string()
            .trim()
            .min(1, 'Specialty is required')
            .max(64, 'Specialty key must be 64 characters or fewer')
            .refine(isSafeSpecialtyKey, 'Invalid specialty key')
            .default('custom'),
        scope: z.enum(CUSTOM_FORM_SCOPES),
        title: z
            .string()
            .trim()
            .min(2, 'Form title must be at least 2 characters')
            .max(120, 'Form title must be 120 characters or fewer'),
        fields: z
            .array(customFormFieldSchema)
            .min(1, 'Add at least one field')
            .max(MAX_CUSTOM_FORM_FIELDS, `A form cannot exceed ${MAX_CUSTOM_FORM_FIELDS} fields`),
        is_active: z.boolean().default(true),
    })
    .superRefine((form, ctx) => {
        const seenKeys = new Set<string>()
        for (let i = 0; i < form.fields.length; i += 1) {
            const key = form.fields[i].key
            if (seenKeys.has(key)) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['fields', i, 'key'],
                    message: `Duplicate field key "${key}"`,
                })
            }
            seenKeys.add(key)
        }
    })

export const toggleCustomFormActiveSchema = z.object({
    id: z.string().uuid('Invalid form ID'),
    is_active: z.boolean(),
})

export const getCustomFormDefinitionsSchema = z.object({
    specialtyKey: z
        .string()
        .trim()
        .refine(isSafeSpecialtyKey, 'Invalid specialty key')
        .optional(),
    scope: z.enum(CUSTOM_FORM_SCOPES).optional(),
    activeOnly: z.boolean().optional(),
})

export type SaveCustomFormDefinitionInput = z.input<typeof saveCustomFormDefinitionSchema>
export type ToggleCustomFormActiveInput = z.input<typeof toggleCustomFormActiveSchema>
export type GetCustomFormDefinitionsInput = z.input<typeof getCustomFormDefinitionsSchema>

export interface CustomFormDefinitionRecord {
    id: string
    clinic_id: string
    specialty_key: string
    scope: CustomFormScope
    title: string
    fields: DynamicFieldDef[]
    is_active: boolean
    created_at: string
    updated_at: string
}

export function getCustomFormValues(
    specialtyData: Record<string, unknown>,
    formId: string
): Record<string, unknown> {
    if (isUnsafeObjectKey(formId) || !UUID_REGEX.test(formId)) return {}
    if (!Object.prototype.hasOwnProperty.call(specialtyData, 'custom_forms')) return {}
    const customForms = specialtyData.custom_forms
    if (!isPlainRecord(customForms)) return {}
    if (!Object.prototype.hasOwnProperty.call(customForms, formId)) return {}
    const formValues = customForms[formId]
    if (!isPlainRecord(formValues)) return {}
    return formValues
}

export function setCustomFormFieldValue(
    specialtyData: Record<string, unknown>,
    formId: string,
    fieldKey: string,
    value: unknown
): Record<string, unknown> {
    if (isUnsafeObjectKey(formId) || !UUID_REGEX.test(formId)) return specialtyData
    if (!isSafeFormKey(fieldKey)) return specialtyData

    const existingForms =
        Object.prototype.hasOwnProperty.call(specialtyData, 'custom_forms') &&
        isPlainRecord(specialtyData.custom_forms)
            ? specialtyData.custom_forms
            : {}

    const nextForms: Record<string, Record<string, unknown>> = {}
    for (const [key, entry] of Object.entries(existingForms)) {
        if (isUnsafeObjectKey(key) || !UUID_REGEX.test(key) || !isPlainRecord(entry)) continue
        nextForms[key] = entry
    }

    const existingFormValues = Object.prototype.hasOwnProperty.call(nextForms, formId)
        ? nextForms[formId]
        : {}
    const nextFormValues: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(existingFormValues)) {
        if (!isSafeFormKey(key)) continue
        nextFormValues[key] = entry
    }
    nextFormValues[fieldKey] = value
    nextForms[formId] = nextFormValues

    return {
        ...specialtyData,
        custom_forms: nextForms,
    }
}
