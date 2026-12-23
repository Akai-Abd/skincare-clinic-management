'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import type { DynamicFieldDef } from '@/lib/specialties/types'

interface DynamicFieldRendererProps {
    fields: DynamicFieldDef[]
    values: Record<string, unknown>
    onChange: (key: string, value: unknown) => void
    disabled?: boolean
    idPrefix?: string
}

export function DynamicFieldRenderer({
    fields,
    values,
    onChange,
    disabled = false,
    idPrefix = 'dyn',
}: DynamicFieldRendererProps) {
    if (fields.length === 0) return null

    return (
        <div className="grid gap-4 md:grid-cols-2">
            {fields.map(field => {
                const rawVal = values[field.key]
                const id = `${idPrefix}-${field.key}`

                if (field.type === 'textarea') {
                    return (
                        <div key={field.key} className="space-y-1.5 md:col-span-2">
                            <Label htmlFor={id}>
                                {field.label}
                                {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                            </Label>
                            <Textarea
                                id={id}
                                disabled={disabled}
                                placeholder={field.placeholder}
                                value={String(rawVal ?? '')}
                                onChange={e => onChange(field.key, e.target.value)}
                            />
                        </div>
                    )
                }

                if (field.type === 'checkbox') {
                    return (
                        <div key={field.key} className="flex items-center space-x-2 pt-6">
                            <Switch
                                id={id}
                                disabled={disabled}
                                checked={Boolean(rawVal)}
                                onCheckedChange={checked => onChange(field.key, Boolean(checked))}
                            />
                            <Label htmlFor={id} className="font-normal cursor-pointer">
                                {field.label}
                            </Label>
                        </div>
                    )
                }

                if (field.type === 'select' && field.options) {
                    return (
                        <div key={field.key} className="space-y-1.5">
                            <Label htmlFor={id}>
                                {field.label}
                                {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                            </Label>
                            <Select
                                disabled={disabled}
                                value={String(rawVal ?? '')}
                                onValueChange={v => onChange(field.key, v)}
                            >
                                <SelectTrigger id={id}>
                                    <SelectValue placeholder={`Select ${field.label.toLowerCase()}`} />
                                </SelectTrigger>
                                <SelectContent>
                                    {field.options.map(opt => (
                                        <SelectItem key={opt} value={opt}>
                                            {opt}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )
                }

                if (field.type === 'multiselect' && field.options) {
                    const selected = Array.isArray(rawVal) ? (rawVal as string[]) : []
                    return (
                        <div key={field.key} className="space-y-2 md:col-span-2">
                            <Label>{field.label}</Label>
                            <div className="flex flex-wrap gap-2">
                                {field.options.map(opt => {
                                    const checked = selected.includes(opt)
                                    return (
                                        <button
                                            key={opt}
                                            type="button"
                                            disabled={disabled}
                                            onClick={() =>
                                                onChange(
                                                    field.key,
                                                    checked
                                                        ? selected.filter(x => x !== opt)
                                                        : [...selected, opt]
                                                )
                                            }
                                            className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                                                checked
                                                    ? 'bg-teal-500/15 border-teal-500 text-teal-400'
                                                    : 'border-border text-muted-foreground hover:border-foreground/40'
                                            }`}
                                        >
                                            {opt}
                                        </button>
                                    )
                                })}
                            </div>
                        </div>
                    )
                }

                if (field.type === 'scale') {
                    const min = field.min ?? 0
                    const max = field.max ?? 10
                    const current = Number(rawVal ?? min)
                    return (
                        <div key={field.key} className="space-y-1.5">
                            <Label htmlFor={id}>
                                {field.label}: <span className="font-bold text-teal-400">{current}/{max}</span>
                            </Label>
                            <input
                                id={id}
                                type="range"
                                disabled={disabled}
                                min={min}
                                max={max}
                                value={current}
                                onChange={e => onChange(field.key, Number(e.target.value))}
                                className="w-full accent-teal-500"
                            />
                        </div>
                    )
                }

                return (
                    <div key={field.key} className="space-y-1.5">
                        <Label htmlFor={id}>
                            {field.label}
                            {field.unit ? ` (${field.unit})` : ''}
                            {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                        </Label>
                        <Input
                            id={id}
                            type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                            disabled={disabled}
                            min={field.min}
                            max={field.max}
                            placeholder={field.placeholder}
                            value={String(rawVal ?? '')}
                            onChange={e =>
                                onChange(
                                    field.key,
                                    field.type === 'number'
                                        ? e.target.value === ''
                                            ? ''
                                            : Number(e.target.value)
                                        : e.target.value
                                )
                            }
                        />
                    </div>
                )
            })}
        </div>
    )
}
