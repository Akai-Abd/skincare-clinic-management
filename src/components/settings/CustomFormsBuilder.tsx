'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import {
    getCustomFormDefinitions,
    saveCustomFormDefinition,
    toggleCustomFormActive,
    type CustomFormDefinitionRecord,
} from '@/actions/custom-forms'
import {
    CUSTOM_FORM_FIELD_TYPES,
    CUSTOM_FORM_SCOPES,
    MAX_CUSTOM_FORM_FIELDS,
    saveCustomFormDefinitionSchema,
    type CustomFormFieldType,
    type CustomFormScope,
} from '@/lib/forms/custom-form-schema'
import { ALL_SPECIALTY_PACKS } from '@/lib/specialties/registry'
import { toast } from 'sonner'
import { AlertCircle, ArrowDown, ArrowUp, Loader2, Pencil, Plus, Save, Trash2 } from 'lucide-react'

interface DraftField {
    key: string
    label: string
    type: CustomFormFieldType
    placeholder: string
    optionsText: string
    unit: string
    min: string
    max: string
    required: boolean
    keyTouched: boolean
}

const FIELD_TYPE_LABELS: Record<CustomFormFieldType, string> = {
    text: 'Short Text',
    textarea: 'Long Text',
    number: 'Number',
    select: 'Dropdown (Select)',
    multiselect: 'Multi-Select Chips',
    date: 'Date',
    checkbox: 'Checkbox / Toggle',
    scale: 'Numeric Scale',
}

function slugifyFieldKey(label: string): string {
    const cleaned = label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 50)
    if (!cleaned) return ''
    return /^[a-z]/.test(cleaned) ? cleaned : `f_${cleaned}`.slice(0, 50)
}

function createEmptyField(): DraftField {
    return {
        key: '',
        label: '',
        type: 'text',
        placeholder: '',
        optionsText: '',
        unit: '',
        min: '',
        max: '',
        required: false,
        keyTouched: false,
    }
}

function formToDraftFields(form: CustomFormDefinitionRecord): DraftField[] {
    return form.fields.map((field) => ({
        key: field.key,
        label: field.label,
        type: field.type,
        placeholder: field.placeholder ?? '',
        optionsText: Array.isArray(field.options) ? field.options.join(', ') : '',
        unit: field.unit ?? '',
        min: field.min !== undefined ? String(field.min) : '',
        max: field.max !== undefined ? String(field.max) : '',
        required: Boolean(field.required),
        keyTouched: true,
    }))
}

export function CustomFormsBuilder() {
    const [forms, setForms] = useState<CustomFormDefinitionRecord[]>([])
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [canManage, setCanManage] = useState(false)
    const [saving, setSaving] = useState(false)
    const [togglingId, setTogglingId] = useState<string | null>(null)

    const [editingOpen, setEditingOpen] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [title, setTitle] = useState('')
    const [specialtyKey, setSpecialtyKey] = useState('custom')
    const [scope, setScope] = useState<CustomFormScope>('encounter')
    const [isActive, setIsActive] = useState(true)
    const [fields, setFields] = useState<DraftField[]>([createEmptyField()])
    const [formError, setFormError] = useState<string | null>(null)

    const loadForms = useCallback(async () => {
        setLoading(true)
        setLoadError(null)
        const res = await getCustomFormDefinitions()
        if (!res.success) {
            setLoadError(res.error || 'Failed to load custom forms')
            setForms([])
            setCanManage(false)
            setLoading(false)
            return
        }
        setForms(res.data)
        setCanManage(res.canManage)
        setLoading(false)
    }, [])

    useEffect(() => {
        void loadForms()
    }, [loadForms])

    function startNewForm() {
        setEditingId(null)
        setTitle('')
        setSpecialtyKey('custom')
        setScope('encounter')
        setIsActive(true)
        setFields([createEmptyField()])
        setFormError(null)
        setEditingOpen(true)
    }

    function startEditForm(form: CustomFormDefinitionRecord) {
        setEditingId(form.id)
        setTitle(form.title)
        setSpecialtyKey(form.specialty_key)
        setScope(form.scope)
        setIsActive(form.is_active)
        setFields(form.fields.length > 0 ? formToDraftFields(form) : [createEmptyField()])
        setFormError(null)
        setEditingOpen(true)
    }

    function cancelEdit() {
        setEditingOpen(false)
        setEditingId(null)
        setFormError(null)
    }

    function updateField(index: number, patch: Partial<DraftField>) {
        setFields((prev) =>
            prev.map((field, i) => {
                if (i !== index) return field
                const next = { ...field, ...patch }
                if (patch.label !== undefined && !field.keyTouched && patch.key === undefined) {
                    next.key = slugifyFieldKey(patch.label)
                }
                return next
            })
        )
    }

    function moveField(index: number, direction: -1 | 1) {
        const target = index + direction
        setFields((prev) => {
            if (target < 0 || target >= prev.length) return prev
            const copy = [...prev]
            const temp = copy[index]
            copy[index] = copy[target]
            copy[target] = temp
            return copy
        })
    }

    function removeField(index: number) {
        setFields((prev) => prev.filter((_, i) => i !== index))
    }

    function addField() {
        setFields((prev) => {
            if (prev.length >= MAX_CUSTOM_FORM_FIELDS) return prev
            return [...prev, createEmptyField()]
        })
    }

    async function handleSave() {
        setFormError(null)

        const payload = {
            id: editingId,
            title,
            specialty_key: specialtyKey,
            scope,
            is_active: isActive,
            fields: fields.map((field) => {
                const requiresOptions = field.type === 'select' || field.type === 'multiselect'
                const options = requiresOptions
                    ? field.optionsText
                          .split(',')
                          .map((opt) => opt.trim())
                          .filter(Boolean)
                    : undefined
                const parsedMin =
                    (field.type === 'number' || field.type === 'scale') && field.min.trim() !== ''
                        ? Number(field.min)
                        : undefined
                const parsedMax =
                    (field.type === 'number' || field.type === 'scale') && field.max.trim() !== ''
                        ? Number(field.max)
                        : undefined

                return {
                    key: field.key,
                    label: field.label,
                    type: field.type,
                    placeholder: field.placeholder || undefined,
                    options,
                    unit: field.type === 'number' ? field.unit || undefined : undefined,
                    min: parsedMin,
                    max: parsedMax,
                    required: field.required,
                }
            }),
        }

        const validation = saveCustomFormDefinitionSchema.safeParse(payload)
        if (!validation.success) {
            setFormError(validation.error.issues[0]?.message || 'Please fix the highlighted form errors')
            return
        }

        setSaving(true)
        try {
            const res = await saveCustomFormDefinition(payload)
            if (!res.success) {
                setFormError(res.error || 'Could not save custom form')
                return
            }
            toast.success(editingId ? 'Custom form updated' : 'Custom form created')
            setEditingOpen(false)
            setEditingId(null)
            await loadForms()
        } finally {
            setSaving(false)
        }
    }

    async function handleToggle(form: CustomFormDefinitionRecord, nextActive: boolean) {
        setTogglingId(form.id)
        try {
            const res = await toggleCustomFormActive({ id: form.id, is_active: nextActive })
            if (!res.success) {
                toast.error(res.error || 'Could not update form status')
                return
            }
            setForms((prev) =>
                prev.map((item) => (item.id === form.id ? { ...item, is_active: nextActive } : item))
            )
            toast.success(nextActive ? 'Form activated' : 'Form deactivated')
        } finally {
            setTogglingId(null)
        }
    }

    const specialtyLabelMap = new Map(ALL_SPECIALTY_PACKS.map((pack) => [pack.key, pack.shortLabel]))

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <CardTitle>Custom Form Builder</CardTitle>
                        <CardDescription>
                            Create hospital-specific structured forms for encounters or patient intake. Encounter forms appear automatically inside the Specialty Chart tab.
                        </CardDescription>
                    </div>
                    {canManage && !editingOpen && (
                        <Button type="button" onClick={startNewForm} className="w-full sm:w-auto">
                            <Plus className="mr-2 h-4 w-4" /> New Custom Form
                        </Button>
                    )}
                </CardHeader>
                <CardContent className="space-y-4">
                    {loadError && (
                        <div
                            role="alert"
                            className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                        >
                            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                            <span>{loadError}</span>
                        </div>
                    )}

                    {!loading && !loadError && !canManage && (
                        <p className="text-xs text-muted-foreground rounded-md border p-3">
                            Read-only access. Only hospital owners, admins, and doctors can create or edit custom forms.
                        </p>
                    )}

                    {loading ? (
                        <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading custom forms...
                        </div>
                    ) : !loadError && forms.length === 0 ? (
                        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                            No custom forms yet. Click &ldquo;New Custom Form&rdquo; to add structured fields tailored to your practice.
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {forms.map((form) => (
                                <div
                                    key={form.id}
                                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border p-4"
                                >
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-medium break-words">{form.title}</span>
                                            <Badge variant="outline" className="capitalize">
                                                {form.scope}
                                            </Badge>
                                            <Badge variant="secondary">
                                                {specialtyLabelMap.get(form.specialty_key as typeof ALL_SPECIALTY_PACKS[number]['key']) ?? form.specialty_key}
                                            </Badge>
                                            <Badge variant={form.is_active ? 'default' : 'outline'}>
                                                {form.is_active ? 'Active' : 'Inactive'}
                                            </Badge>
                                        </div>
                                        <p className="text-xs text-muted-foreground">
                                            {form.fields.length} field{form.fields.length === 1 ? '' : 's'}
                                        </p>
                                    </div>
                                    {canManage && (
                                        <div className="flex items-center gap-3 shrink-0">
                                            <div className="flex items-center gap-2">
                                                <Switch
                                                    checked={form.is_active}
                                                    disabled={togglingId === form.id}
                                                    aria-label={`Toggle ${form.title} active state`}
                                                    onCheckedChange={(checked) => void handleToggle(form, Boolean(checked))}
                                                />
                                                <span className="text-xs text-muted-foreground">
                                                    {form.is_active ? 'On' : 'Off'}
                                                </span>
                                            </div>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => startEditForm(form)}
                                            >
                                                <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            {editingOpen && canManage && (
                <Card>
                    <CardHeader>
                        <CardTitle className="text-lg">
                            {editingId ? 'Edit Custom Form' : 'Create Custom Form'}
                        </CardTitle>
                        <CardDescription>
                            Up to {MAX_CUSTOM_FORM_FIELDS} fields per form. Field keys must be unique lowercase identifiers (letters, numbers, underscores).
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        {formError && (
                            <div
                                role="alert"
                                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                            >
                                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                                <span>{formError}</span>
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-1.5 md:col-span-2">
                                <Label htmlFor="cf-title">Form Title *</Label>
                                <Input
                                    id="cf-title"
                                    maxLength={120}
                                    placeholder="e.g. Pre-Laser Skin Screening"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="cf-scope">Scope *</Label>
                                <Select value={scope} onValueChange={(v) => setScope(v as CustomFormScope)}>
                                    <SelectTrigger id="cf-scope">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {CUSTOM_FORM_SCOPES.map((item) => (
                                            <SelectItem key={item} value={item} className="capitalize">
                                                {item === 'encounter' ? 'Encounter (Runtime Chart)' : 'Patient Intake'}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5 md:col-span-2">
                                <Label htmlFor="cf-specialty">Specialty</Label>
                                <Select value={specialtyKey} onValueChange={setSpecialtyKey}>
                                    <SelectTrigger id="cf-specialty">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="custom">All / Custom (Applies to any specialty)</SelectItem>
                                        {ALL_SPECIALTY_PACKS.filter((p) => p.key !== 'custom').map((pack) => (
                                            <SelectItem key={pack.key} value={pack.key}>
                                                {pack.shortLabel}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="flex items-center space-x-2 pt-6">
                                <Switch
                                    id="cf-active"
                                    checked={isActive}
                                    onCheckedChange={(checked) => setIsActive(Boolean(checked))}
                                />
                                <Label htmlFor="cf-active" className="font-normal cursor-pointer">
                                    Active immediately
                                </Label>
                            </div>
                        </div>

                        <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <h4 className="text-sm font-semibold">
                                    Fields ({fields.length}/{MAX_CUSTOM_FORM_FIELDS})
                                </h4>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={addField}
                                    disabled={fields.length >= MAX_CUSTOM_FORM_FIELDS}
                                >
                                    <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Field
                                </Button>
                            </div>

                            {fields.map((field, index) => {
                                const needsOptions = field.type === 'select' || field.type === 'multiselect'
                                const supportsBounds = field.type === 'number' || field.type === 'scale'

                                return (
                                    <div key={index} className="rounded-lg border p-4 space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-medium text-muted-foreground">
                                                Field {index + 1}
                                            </span>
                                            <div className="flex items-center gap-1">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-7 w-7"
                                                    disabled={index === 0}
                                                    onClick={() => moveField(index, -1)}
                                                    aria-label={`Move field ${index + 1} up`}
                                                >
                                                    <ArrowUp className="h-3.5 w-3.5" />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-7 w-7"
                                                    disabled={index === fields.length - 1}
                                                    onClick={() => moveField(index, 1)}
                                                    aria-label={`Move field ${index + 1} down`}
                                                >
                                                    <ArrowDown className="h-3.5 w-3.5" />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-7 w-7 text-destructive hover:text-destructive"
                                                    disabled={fields.length <= 1}
                                                    onClick={() => removeField(index)}
                                                    aria-label={`Remove field ${index + 1}`}
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                            <div className="space-y-1">
                                                <Label htmlFor={`cf-label-${index}`}>Label *</Label>
                                                <Input
                                                    id={`cf-label-${index}`}
                                                    maxLength={100}
                                                    placeholder="e.g. Pain Score"
                                                    value={field.label}
                                                    onChange={(e) => updateField(index, { label: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label htmlFor={`cf-key-${index}`}>Key *</Label>
                                                <Input
                                                    id={`cf-key-${index}`}
                                                    maxLength={50}
                                                    placeholder="e.g. pain_score"
                                                    value={field.key}
                                                    onChange={(e) =>
                                                        updateField(index, { key: e.target.value, keyTouched: true })
                                                    }
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label htmlFor={`cf-type-${index}`}>Type *</Label>
                                                <Select
                                                    value={field.type}
                                                    onValueChange={(v) =>
                                                        updateField(index, { type: v as CustomFormFieldType })
                                                    }
                                                >
                                                    <SelectTrigger id={`cf-type-${index}`}>
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {CUSTOM_FORM_FIELD_TYPES.map((type) => (
                                                            <SelectItem key={type} value={type}>
                                                                {FIELD_TYPE_LABELS[type]}
                                                            </SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                            {needsOptions ? (
                                                <div className="space-y-1 md:col-span-2">
                                                    <Label htmlFor={`cf-options-${index}`}>
                                                        Options (comma-separated) *
                                                    </Label>
                                                    <Input
                                                        id={`cf-options-${index}`}
                                                        placeholder="e.g. Mild, Moderate, Severe"
                                                        value={field.optionsText}
                                                        onChange={(e) =>
                                                            updateField(index, { optionsText: e.target.value })
                                                        }
                                                    />
                                                </div>
                                            ) : (
                                                <div className="space-y-1 md:col-span-2">
                                                    <Label htmlFor={`cf-placeholder-${index}`}>
                                                        Placeholder (optional)
                                                    </Label>
                                                    <Input
                                                        id={`cf-placeholder-${index}`}
                                                        maxLength={160}
                                                        placeholder="Helper text shown inside the input"
                                                        value={field.placeholder}
                                                        onChange={(e) =>
                                                            updateField(index, { placeholder: e.target.value })
                                                        }
                                                    />
                                                </div>
                                            )}
                                            <div className="flex items-center space-x-2 pt-5">
                                                <Switch
                                                    id={`cf-required-${index}`}
                                                    checked={field.required}
                                                    onCheckedChange={(checked) =>
                                                        updateField(index, { required: Boolean(checked) })
                                                    }
                                                />
                                                <Label htmlFor={`cf-required-${index}`} className="font-normal cursor-pointer">
                                                    Required
                                                </Label>
                                            </div>
                                        </div>

                                        {supportsBounds && (
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                                <div className="space-y-1">
                                                    <Label htmlFor={`cf-min-${index}`}>Min</Label>
                                                    <Input
                                                        id={`cf-min-${index}`}
                                                        type="number"
                                                        placeholder="0"
                                                        value={field.min}
                                                        onChange={(e) => updateField(index, { min: e.target.value })}
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label htmlFor={`cf-max-${index}`}>Max</Label>
                                                    <Input
                                                        id={`cf-max-${index}`}
                                                        type="number"
                                                        placeholder="10"
                                                        value={field.max}
                                                        onChange={(e) => updateField(index, { max: e.target.value })}
                                                    />
                                                </div>
                                                {field.type === 'number' && (
                                                    <div className="space-y-1">
                                                        <Label htmlFor={`cf-unit-${index}`}>Unit</Label>
                                                        <Input
                                                            id={`cf-unit-${index}`}
                                                            maxLength={30}
                                                            placeholder="e.g. mm, kg, %"
                                                            value={field.unit}
                                                            onChange={(e) => updateField(index, { unit: e.target.value })}
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>

                        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t">
                            <Button type="button" variant="outline" onClick={cancelEdit} disabled={saving}>
                                Cancel
                            </Button>
                            <Button type="button" onClick={() => void handleSave()} disabled={saving}>
                                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                                {editingId ? 'Save Changes' : 'Create Form'}
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            )}
        </div>
    )
}
