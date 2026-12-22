'use client'

import { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import {
    calculateBMI,
    calculatePregnancyDates,
    scoreGAD7,
    scorePHQ9,
} from '@/lib/clinical/safety'

interface WidgetProps {
    data: Record<string, unknown>
    onChange: (next: Record<string, unknown>) => void
    readOnly?: boolean
}

const UPPER_TEETH_FDI = ['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28']
const LOWER_TEETH_FDI = ['48', '47', '46', '45', '44', '43', '42', '41', '31', '32', '33', '34', '35', '36', '37', '38']
const TOOTH_CONDITIONS = ['healthy', 'caries', 'filled', 'crown', 'rct', 'missing', 'implant', 'extraction_needed']
const TOOTH_COLORS: Record<string, string> = {
    healthy: 'bg-muted text-foreground',
    caries: 'bg-rose-500/20 border-rose-500 text-rose-400',
    filled: 'bg-blue-500/20 border-blue-500 text-blue-400',
    crown: 'bg-amber-500/20 border-amber-500 text-amber-400',
    rct: 'bg-purple-500/20 border-purple-500 text-purple-400',
    missing: 'bg-slate-800 border-slate-600 text-slate-400 line-through',
    implant: 'bg-teal-500/20 border-teal-500 text-teal-400',
    extraction_needed: 'bg-red-600/25 border-red-600 text-red-400',
}

export function DentalOdontogramWidget({ data, onChange, readOnly }: WidgetProps) {
    const chart = (data.odontogram as Record<string, string>) || {}
    const [selectedTooth, setSelectedTooth] = useState<string>('16')
    const [condition, setCondition] = useState<string>('caries')

    function applyTooth(tooth: string) {
        if (readOnly) return
        setSelectedTooth(tooth)
        const next = { ...chart, [tooth]: condition }
        onChange({ ...data, odontogram: next })
    }

    const renderRow = (teeth: string[]) => (
        <div className="grid grid-cols-8 sm:grid-cols-16 gap-1">
            {teeth.map(t => {
                const status = chart[t] || 'healthy'
                return (
                    <button
                        key={t}
                        type="button"
                        disabled={readOnly}
                        onClick={() => applyTooth(t)}
                        className={`p-1.5 rounded border text-xs font-mono transition-colors ${TOOTH_COLORS[status] || TOOTH_COLORS.healthy} ${selectedTooth === t ? 'ring-2 ring-teal-400' : ''}`}
                        title={`Tooth ${t}: ${status}`}
                    >
                        {t}
                    </button>
                )
            })}
        </div>
    )

    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="text-base">Interactive Odontogram (FDI Adult 32-Tooth Chart)</CardTitle>
                <CardDescription>Select a condition, then click teeth to chart status.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                {!readOnly && (
                    <div className="flex flex-wrap gap-2 items-center">
                        <Label className="text-xs">Condition:</Label>
                        <Select value={condition} onValueChange={setCondition}>
                            <SelectTrigger className="w-full sm:w-48 h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                {TOOTH_CONDITIONS.map(c => (
                                    <SelectItem key={c} value={c}>{c.replace('_', ' ')}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                )}
                <div className="space-y-2 overflow-x-auto pb-1">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Upper Arch</p>
                    {renderRow(UPPER_TEETH_FDI)}
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground pt-2">Lower Arch</p>
                    {renderRow(LOWER_TEETH_FDI)}
                </div>
            </CardContent>
        </Card>
    )
}

const DERM_ZONES = ['Scalp', 'Face', 'Neck', 'Chest', 'Upper Back', 'Lower Back', 'Abdomen', 'Left Arm', 'Right Arm', 'Left Hand', 'Right Hand', 'Left Leg', 'Right Leg', 'Feet']

export function DermatologyBodyMapWidget({ data, onChange, readOnly }: WidgetProps) {
    const selected = Array.isArray(data.body_sites) ? (data.body_sites as string[]) : []
    function toggle(zone: string) {
        if (readOnly) return
        const next = selected.includes(zone) ? selected.filter(z => z !== zone) : [...selected, zone]
        onChange({ ...data, body_sites: next })
    }
    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="text-base">Dermatology Body Site Map</CardTitle>
                <CardDescription>Mark all affected anatomical sites for this encounter.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
                {DERM_ZONES.map(zone => (
                    <button
                        key={zone}
                        type="button"
                        disabled={readOnly}
                        onClick={() => toggle(zone)}
                        className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                            selected.includes(zone)
                                ? 'bg-purple-500/20 border-purple-500 text-purple-300 font-semibold'
                                : 'border-border text-muted-foreground hover:border-foreground/40'
                        }`}
                    >
                        {zone}
                    </button>
                ))}
            </CardContent>
        </Card>
    )
}

export function ObgynAntenatalWidget({ data, onChange, readOnly }: WidgetProps) {
    const lmp = String(data.lmp_date || '')
    const calc = lmp ? calculatePregnancyDates(lmp) : null
    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="text-base">Antenatal Calculator (Naegele&apos;s Rule)</CardTitle>
                <CardDescription>Auto-calculates EDD, gestational age, and trimester from LMP.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2 items-end">
                <div className="space-y-1.5">
                    <Label>Last Menstrual Period (LMP)</Label>
                    <Input
                        type="date"
                        disabled={readOnly}
                        value={lmp}
                        onChange={e => onChange({ ...data, lmp_date: e.target.value })}
                    />
                </div>
                {calc && (
                    <div className="flex flex-wrap gap-2">
                        <Badge variant="outline">EDD: {calc.edd}</Badge>
                        <Badge variant="secondary">GA: {calc.gestationalWeeks}w {calc.gestationalDays}d</Badge>
                        <Badge>Trimester {calc.trimester}</Badge>
                    </div>
                )}
            </CardContent>
        </Card>
    )
}

export function OphthalmologyRefractionWidget({ data, onChange, readOnly }: WidgetProps) {
    const rx = (data.refraction as Record<string, string>) || {}
    const update = (k: string, v: string) => onChange({ ...data, refraction: { ...rx, [k]: v } })
    const cols = ['sph', 'cyl', 'axis', 'add', 'va', 'iop']
    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="text-base">Refraction & IOP Grid (OD / OS)</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
                <table className="w-full text-xs">
                    <thead>
                        <tr className="text-muted-foreground border-b">
                            <th className="py-1.5 pr-2 text-left">Eye</th>
                            {cols.map(c => <th key={c} className="py-1.5 px-1 uppercase">{c}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {(['od', 'os'] as const).map(eye => (
                            <tr key={eye} className="border-b last:border-0">
                                <td className="py-2 pr-2 font-semibold uppercase">{eye === 'od' ? 'OD (Right)' : 'OS (Left)'}</td>
                                {cols.map(c => (
                                    <td key={c} className="p-1">
                                        <Input
                                            className="h-8 text-xs min-w-[64px]"
                                            disabled={readOnly}
                                            value={rx[`${eye}_${c}`] || ''}
                                            onChange={e => update(`${eye}_${c}`, e.target.value)}
                                        />
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </CardContent>
        </Card>
    )
}

const PHQ9_LABELS = [
    'Little interest or pleasure',
    'Feeling down or hopeless',
    'Trouble sleeping / oversleeping',
    'Feeling tired / low energy',
    'Poor appetite or overeating',
    'Feeling bad about yourself',
    'Trouble concentrating',
    'Moving slowly or restless',
    'Thoughts of self-harm',
]

const GAD7_LABELS = [
    'Feeling nervous, anxious, or on edge',
    'Not being able to stop or control worrying',
    'Worrying too much about different things',
    'Trouble relaxing',
    'Being so restless it is hard to sit still',
    'Becoming easily annoyed or irritable',
    'Feeling afraid as if something awful might happen',
]

function normalizeScaleArray(raw: unknown, length: number): (number | undefined)[] {
    const out: (number | undefined)[] = Array.from({ length }, () => undefined)
    if (Array.isArray(raw)) {
        for (let i = 0; i < length; i++) {
            const v = raw[i]
            if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3) {
                out[i] = v
            }
        }
    }
    return out
}

export function MentalHealthScalesWidget({ data, onChange, readOnly }: WidgetProps) {
    const phq = normalizeScaleArray(data.phq9, 9)
    const gad = normalizeScaleArray(data.gad7, 7)
    const phqResult = scorePHQ9(phq)
    const gadResult = scoreGAD7(gad)

    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="text-base">Validated Screening Scales (PHQ-9 & GAD-7)</CardTitle>
                <div className="flex flex-wrap gap-2 pt-1">
                    <Badge variant="outline">PHQ-9: {phqResult.total}/27 ({phqResult.severity})</Badge>
                    <Badge variant="outline">GAD-7: {gadResult.total}/21 ({gadResult.severity})</Badge>
                    {phqResult.selfHarmAlert && (
                        <Badge variant="destructive">
                            Safety Alert: Positive Q9 Self-Harm Screen
                        </Badge>
                    )}
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                {phqResult.selfHarmAlert && (
                    <div
                        role="alert"
                        className="rounded-lg border border-rose-500/50 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200"
                    >
                        <strong>Urgent clinical safety alert:</strong> Patient endorsed thoughts of self-harm or being better off dead (PHQ-9 Q9 &gt; 0). Perform immediate suicide risk assessment and document safety plan.
                    </div>
                )}
                <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                        <p className="text-xs font-semibold">PHQ-9 (0=None, 1=Several days, 2=Half, 3=Nearly every day)</p>
                        {PHQ9_LABELS.map((label, i) => (
                            <div key={label} className="flex items-center justify-between gap-2 text-xs">
                                <span className="truncate">{i + 1}. {label}</span>
                                <Input
                                    type="number"
                                    min={0}
                                    max={3}
                                    step={1}
                                    placeholder="—"
                                    disabled={readOnly}
                                    className="w-16 h-7 text-xs shrink-0"
                                    value={phq[i] ?? ''}
                                    onChange={e => {
                                        const next = [...phq]
                                        const rawVal = e.target.value
                                        const parsed = Number(rawVal)
                                        next[i] =
                                            rawVal === '' || !Number.isFinite(parsed)
                                                ? undefined
                                                : Math.min(3, Math.max(0, Math.trunc(parsed)))
                                        onChange({ ...data, phq9: next })
                                    }}
                                />
                            </div>
                        ))}
                    </div>
                    <div className="space-y-2">
                        <p className="text-xs font-semibold">GAD-7 (0=None, 1=Several days, 2=Half, 3=Nearly every day)</p>
                        {GAD7_LABELS.map((label, i) => (
                            <div key={label} className="flex items-center justify-between gap-2 text-xs">
                                <span className="truncate">{i + 1}. {label}</span>
                                <Input
                                    type="number"
                                    min={0}
                                    max={3}
                                    step={1}
                                    placeholder="—"
                                    disabled={readOnly}
                                    className="w-16 h-7 text-xs shrink-0"
                                    value={gad[i] ?? ''}
                                    onChange={e => {
                                        const next = [...gad]
                                        const rawVal = e.target.value
                                        const parsed = Number(rawVal)
                                        next[i] =
                                            rawVal === '' || !Number.isFinite(parsed)
                                                ? undefined
                                                : Math.min(3, Math.max(0, Math.trunc(parsed)))
                                        onChange({ ...data, gad7: next })
                                    }}
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}

export function GenericMetricCardWidget({
    title,
    description,
    fields,
    data,
    onChange,
    readOnly,
    showBmi = false,
}: WidgetProps & {
    title: string
    description: string
    fields: { key: string; label: string; placeholder?: string }[]
    showBmi?: boolean
}) {
    const bmi =
        showBmi && data.height_cm && data.weight_kg
            ? calculateBMI(Number(data.height_cm), Number(data.weight_kg))
            : null
    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="text-base">{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                {fields.map(f => (
                    <div key={f.key} className="space-y-1">
                        <Label className="text-xs">{f.label}</Label>
                        <Input
                            disabled={readOnly}
                            placeholder={f.placeholder}
                            value={String(data[f.key] ?? '')}
                            onChange={e => onChange({ ...data, [f.key]: e.target.value })}
                        />
                    </div>
                ))}
                {bmi !== null && (
                    <div className="flex items-end">
                        <Badge variant="secondary">Auto BMI: {bmi}</Badge>
                    </div>
                )}
                {!readOnly && (
                    <div className="sm:col-span-2 md:col-span-3 flex justify-end">
                        <span className="text-[11px] text-muted-foreground">
                            Changes auto-sync with encounter draft
                        </span>
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
