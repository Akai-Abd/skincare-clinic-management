'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DynamicFieldRenderer } from '@/components/specialties/DynamicFieldRenderer'
import { SpecialtyWidgetHost } from '@/components/specialties/SpecialtyWidgetHost'
import { IcdCodeSearch } from '@/components/encounters/IcdCodeSearch'
import { ALL_SPECIALTY_PACKS, getSpecialtyPack } from '@/lib/specialties/registry'
import {
    getCustomFormValues,
    setCustomFormFieldValue,
    type CustomFormDefinitionRecord,
} from '@/lib/forms/custom-form-schema'
import {
    createEncounter,
    updateEncounterDraft,
    signEncounter,
    addEncounterAddendum,
} from '@/actions/encounters'
import { toast } from 'sonner'
import { AlertCircle, CheckCircle2, FileBadge2, Loader2, Lock, Save, Send } from 'lucide-react'

interface EncounterFormProps {
    patients: { id: string; full_name: string; patient_code?: string }[]
    initialPatientId?: string
    initialAppointmentId?: string
    enabledSpecialties: string[]
    customForms?: CustomFormDefinitionRecord[]
    customFormsLoadError?: string | null
    canViewConfidential: boolean
    confidentialLoadFailed?: boolean
    canSign: boolean
    canWrite?: boolean
    existingEncounter?: {
        id: string
        patient_id: string
        specialty_key: string
        visit_type: string
        chief_complaint?: string | null
        subjective?: string | null
        objective?: string | null
        assessment?: string | null
        plan?: string | null
        confidential_notes?: string | null
        specialty_data?: Record<string, unknown> | null
        status: string
        follow_up_date?: string | null
        follow_up_instructions?: string | null
    }
}

export function EncounterWorkspaceClient({
    patients,
    initialPatientId = '',
    initialAppointmentId,
    enabledSpecialties,
    customForms = [],
    customFormsLoadError = null,
    canViewConfidential,
    confidentialLoadFailed = false,
    canSign,
    canWrite = true,
    existingEncounter,
}: EncounterFormProps) {
    const router = useRouter()
    const isSigned =
        existingEncounter?.status === 'signed' ||
        existingEncounter?.status === 'amended'
    const isLocked = isSigned || !canWrite

    const [patientId, setPatientId] = useState(existingEncounter?.patient_id || initialPatientId)
    const [specialtyKey, setSpecialtyKey] = useState(
        existingEncounter?.specialty_key || enabledSpecialties[0] || 'general_medicine'
    )
    const [visitType, setVisitType] = useState(existingEncounter?.visit_type || 'new')
    const [chiefComplaint, setChiefComplaint] = useState(existingEncounter?.chief_complaint || '')
    const [subjective, setSubjective] = useState(existingEncounter?.subjective || '')
    const [objective, setObjective] = useState(existingEncounter?.objective || '')
    const [assessment, setAssessment] = useState(existingEncounter?.assessment || '')
    const [plan, setPlan] = useState(existingEncounter?.plan || '')
    const [confidentialNotes, setConfidentialNotes] = useState(
        existingEncounter?.confidential_notes || ''
    )
    const [specialtyData, setSpecialtyData] = useState<Record<string, unknown>>(
        (existingEncounter?.specialty_data as Record<string, unknown>) || {}
    )
    const [followUpDate, setFollowUpDate] = useState(existingEncounter?.follow_up_date || '')
    const [followUpInstructions, setFollowUpInstructions] = useState(
        existingEncounter?.follow_up_instructions || ''
    )
    const [addendum, setAddendum] = useState('')
    const [saving, setSaving] = useState(false)

    const pack = getSpecialtyPack(specialtyKey)
    const selectablePacks =
        enabledSpecialties.length > 0
            ? ALL_SPECIALTY_PACKS.filter(p => enabledSpecialties.includes(p.key))
            : ALL_SPECIALTY_PACKS
    const activeCustomForms = customForms.filter(
        form =>
            form.is_active &&
            form.scope === 'encounter' &&
            (form.specialty_key === specialtyKey || form.specialty_key === 'custom')
    )

    async function handleSave() {
        if (!patientId) {
            toast.error('Please select a patient')
            return
        }
        setSaving(true)
        try {
            const res = await createEncounter({
                patient_id: patientId,
                appointment_id: initialAppointmentId || null,
                specialty_key: specialtyKey,
                visit_type: visitType as 'new' | 'follow_up' | 'procedure' | 'telehealth' | 'emergency' | 'home_visit' | 'vaccination',
                chief_complaint: chiefComplaint,
                subjective,
                objective,
                assessment,
                plan,
                confidential_notes: canViewConfidential ? confidentialNotes : undefined,
                specialty_data: specialtyData,
                follow_up_date: followUpDate || null,
                follow_up_instructions: followUpInstructions,
            })
            if (!res.success) {
                toast.error(res.error || 'Could not save encounter')
                return
            }
            toast.success('Encounter saved')
            router.push(`/encounters/${res.id}`)
            router.refresh()
        } finally {
            setSaving(false)
        }
    }

    function buildDraftPayload() {
        return {
            specialty_key: specialtyKey,
            visit_type: visitType as 'new' | 'follow_up' | 'procedure' | 'telehealth' | 'emergency' | 'home_visit' | 'vaccination',
            chief_complaint: chiefComplaint,
            subjective,
            objective,
            assessment,
            plan,
            confidential_notes: canViewConfidential && !confidentialLoadFailed ? confidentialNotes : undefined,
            specialty_data: specialtyData,
            follow_up_date: followUpDate || null,
            follow_up_instructions: followUpInstructions,
        }
    }

    async function handleSaveDraft() {
        if (!existingEncounter || isSigned) return
        setSaving(true)
        try {
            const res = await updateEncounterDraft(existingEncounter.id, buildDraftPayload())
            if (!res.success) {
                toast.error(res.error || 'Could not save encounter changes')
                return
            }
            toast.success('Draft saved')
            router.refresh()
        } finally {
            setSaving(false)
        }
    }

    async function handleSign() {
        if (!existingEncounter || isSigned) return
        setSaving(true)
        try {
            const saveRes = await updateEncounterDraft(existingEncounter.id, buildDraftPayload())
            if (!saveRes.success) {
                toast.error(saveRes.error || 'Could not save latest changes before signing')
                return
            }
            const res = await signEncounter(existingEncounter.id)
            if (!res.success) toast.error(res.error || 'Failed to sign encounter')
            else {
                toast.success('Encounter signed & locked')
                router.refresh()
            }
        } finally {
            setSaving(false)
        }
    }

    async function handleAddendum() {
        if (!existingEncounter || !addendum.trim()) return
        setSaving(true)
        try {
            const res = await addEncounterAddendum(existingEncounter.id, addendum)
            if (!res.success) toast.error(res.error || 'Failed to add addendum')
            else {
                setAddendum('')
                toast.success('Addendum recorded')
                router.refresh()
            }
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="space-y-6 max-w-5xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                            {existingEncounter ? 'Clinical Encounter' : 'New Clinical Encounter'}
                        </h1>
                        {existingEncounter && (
                            <Badge variant={isSigned ? 'default' : 'secondary'}>
                                {isSigned && <Lock className="w-3 h-3 mr-1" />}
                                {existingEncounter.status}
                            </Badge>
                        )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                        {pack.label} — Structured SOAP note, specialty chart & follow-up plan.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {!existingEncounter && canWrite && (
                        <Button onClick={handleSave} disabled={saving}>
                            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                            Save Encounter
                        </Button>
                    )}
                    {existingEncounter && !isSigned && canWrite && (
                        <Button variant="outline" onClick={handleSaveDraft} disabled={saving}>
                            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                            Save Draft
                        </Button>
                    )}
                    {existingEncounter && !isSigned && canSign && (
                        <Button onClick={handleSign} disabled={saving}>
                            <CheckCircle2 className="w-4 h-4 mr-2" /> Sign & Lock Note
                        </Button>
                    )}
                </div>
            </div>

            <Card>
                <CardContent className="pt-6 grid gap-4 md:grid-cols-3">
                    <div className="space-y-1.5">
                        <Label>Patient *</Label>
                        <Select
                            value={patientId}
                            onValueChange={setPatientId}
                            disabled={Boolean(existingEncounter)}
                        >
                            <SelectTrigger className="w-full"><SelectValue placeholder="Choose patient" /></SelectTrigger>
                            <SelectContent>
                                {patients.map(p => (
                                    <SelectItem key={p.id} value={p.id}>
                                        {p.full_name} {p.patient_code ? `(${p.patient_code})` : ''}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-1.5">
                        <Label>Specialty Module</Label>
                        <Select
                            value={specialtyKey}
                            onValueChange={setSpecialtyKey}
                            disabled={isLocked}
                        >
                            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                {(selectablePacks.length > 0 ? selectablePacks : ALL_SPECIALTY_PACKS).map(p => (
                                    <SelectItem key={p.key} value={p.key}>{p.shortLabel}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-1.5">
                        <Label>Visit Type</Label>
                        <Select value={visitType} onValueChange={setVisitType} disabled={isLocked}>
                            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="new">New Consultation</SelectItem>
                                <SelectItem value="follow_up">Follow-up</SelectItem>
                                <SelectItem value="procedure">{pack.terminology.treatment}</SelectItem>
                                <SelectItem value="telehealth">Teleconsultation</SelectItem>
                                <SelectItem value="vaccination">Vaccination</SelectItem>
                                <SelectItem value="emergency">Urgent / Emergency</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </CardContent>
            </Card>

            <Tabs defaultValue="soap" className="w-full">
                <TabsList>
                    <TabsTrigger value="soap">SOAP Note</TabsTrigger>
                    <TabsTrigger value="specialty">{pack.shortLabel} Chart</TabsTrigger>
                    <TabsTrigger value="followup">Follow-up & Recall</TabsTrigger>
                </TabsList>

                <TabsContent value="soap" className="space-y-4 mt-4">
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">{pack.terminology.concern} & SOAP Documentation</CardTitle>
                            <CardDescription>Signed encounters are locked for medico-legal integrity.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="space-y-1.5">
                                <Label>{pack.terminology.concern}</Label>
                                <Input
                                    disabled={isLocked}
                                    placeholder="Primary reason for visit..."
                                    value={chiefComplaint}
                                    onChange={e => setChiefComplaint(e.target.value)}
                                />
                            </div>
                            <div className="grid gap-4 md:grid-cols-2">
                                <div className="space-y-1.5">
                                    <Label>Subjective (S)</Label>
                                    <Textarea disabled={isLocked} rows={4} value={subjective} onChange={e => setSubjective(e.target.value)} placeholder="Patient history, symptoms, duration..." />
                                </div>
                                <div className="space-y-1.5">
                                    <Label>Objective (O)</Label>
                                    <Textarea disabled={isLocked} rows={4} value={objective} onChange={e => setObjective(e.target.value)} placeholder="Physical exam, key vitals, lab findings..." />
                                </div>
                                <div className="space-y-1.5">
                                    <Label>Assessment (A)</Label>
                                    <Textarea disabled={isLocked} rows={4} value={assessment} onChange={e => setAssessment(e.target.value)} placeholder="Working diagnosis, differential..." />
                                </div>
                                <div className="space-y-1.5">
                                    <Label>Plan (P)</Label>
                                    <Textarea disabled={isLocked} rows={4} value={plan} onChange={e => setPlan(e.target.value)} placeholder="Medications, tests, counseling, referrals..." />
                                </div>
                            </div>
                            {canViewConfidential && (
                                <div className="space-y-1.5 pt-2 border-t">
                                    <Label className="text-rose-400">
                                        Confidential Provider Notes (Hidden from reception / non-clinical staff)
                                    </Label>
                                    {confidentialLoadFailed ? (
                                        <p className="text-xs text-amber-500 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5">
                                            Confidential notes could not be loaded. Editing is disabled so existing stored notes are not overwritten.
                                        </p>
                                    ) : (
                                        <Textarea
                                            disabled={isLocked}
                                            rows={3}
                                            value={confidentialNotes}
                                            onChange={e => setConfidentialNotes(e.target.value)}
                                            placeholder="Sensitive clinical or therapy notes..."
                                        />
                                    )}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <IcdCodeSearch
                        key={patientId}
                        patientId={patientId}
                        encounterId={existingEncounter?.id ?? ''}
                        specialtyKey={specialtyKey}
                        disabled={isLocked}
                        onAdded={() => router.refresh()}
                    />

                    {patientId && (
                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-base">Certificates &amp; Specialist Referrals</CardTitle>
                                <CardDescription>
                                    Issue printable medical certificates or manage specialist referrals from this patient&apos;s Clinical Records tab.
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="flex flex-wrap gap-2">
                                <Button variant="outline" size="sm" asChild>
                                    <Link href={`/patients/${patientId}`}>
                                        <FileBadge2 className="w-4 h-4 mr-2" />
                                        Medical Certificates
                                    </Link>
                                </Button>
                                <Button variant="outline" size="sm" asChild>
                                    <Link href={`/patients/${patientId}`}>
                                        <Send className="w-4 h-4 mr-2" />
                                        Referrals &amp; Clinical Records
                                    </Link>
                                </Button>
                            </CardContent>
                        </Card>
                    )}
                </TabsContent>

                <TabsContent value="specialty" className="space-y-4 mt-4">
                    <SpecialtyWidgetHost
                        widgetKeys={pack.widgetKeys}
                        data={specialtyData}
                        onChange={setSpecialtyData}
                        readOnly={isLocked}
                    />
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">{pack.shortLabel} Structured Fields</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <DynamicFieldRenderer
                                fields={pack.encounterFields}
                                values={specialtyData}
                                disabled={isLocked}
                                onChange={(k, v) => setSpecialtyData(prev => ({ ...prev, [k]: v }))}
                            />
                        </CardContent>
                    </Card>
                    {customFormsLoadError && (
                        <div
                            role="alert"
                            className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                        >
                            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                            <span>{customFormsLoadError}</span>
                        </div>
                    )}
                    {activeCustomForms.map(form => (
                        <Card key={form.id}>
                            <CardHeader>
                                <CardTitle className="text-base">{form.title}</CardTitle>
                                <CardDescription>
                                    Custom hospital form ({form.specialty_key === 'custom' ? 'All specialties' : pack.shortLabel})
                                </CardDescription>
                            </CardHeader>
                            <CardContent>
                                <DynamicFieldRenderer
                                    fields={form.fields}
                                    values={getCustomFormValues(specialtyData, form.id)}
                                    disabled={isLocked}
                                    idPrefix={`cf-${form.id}`}
                                    onChange={(k, v) =>
                                        setSpecialtyData(prev => setCustomFormFieldValue(prev, form.id, k, v))
                                    }
                                />
                            </CardContent>
                        </Card>
                    ))}
                </TabsContent>

                <TabsContent value="followup" className="mt-4">
                    <Card>
                        <CardContent className="pt-6 grid gap-4 md:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label>Next Follow-up Date</Label>
                                <Input
                                    type="date"
                                    disabled={isLocked}
                                    value={followUpDate}
                                    onChange={e => setFollowUpDate(e.target.value)}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Recall / Reminder Reason</Label>
                                <Input
                                    disabled={isLocked}
                                    placeholder="e.g. Repeat HbA1c & review"
                                    value={followUpInstructions}
                                    onChange={e => setFollowUpInstructions(e.target.value)}
                                />
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            {isSigned && existingEncounter && canWrite && (
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Add Timestamped Addendum</CardTitle>
                        <CardDescription>
                            Because this encounter is signed and locked, post-signature updates are appended as immutable addenda.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <Textarea
                            rows={3}
                            placeholder="Document correction, lab correlation, or clarification..."
                            value={addendum}
                            onChange={e => setAddendum(e.target.value)}
                        />
                        <Button type="button" onClick={handleAddendum} disabled={saving || !addendum.trim()}>
                            Append Addendum
                        </Button>
                    </CardContent>
                </Card>
            )}
        </div>
    )
}
