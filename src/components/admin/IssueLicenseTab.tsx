'use client'

import { useState, useTransition } from 'react'
import { KeyRound, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
    issueManualClinicLicense,
    type AdminClinicOptionDTO,
    type AdminPlanOptionDTO,
} from '@/actions/platform-admin'
import {
    LICENSE_DURATION_PRESETS,
    normalizeSubscriptionId,
    type LicenseDurationPreset,
} from '@/lib/licensing/admin-issuer-schema'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import {
    ClientDetailsFields,
    EMPTY_CLIENT_DETAILS,
    type ClientDetailsFormValue,
} from './ClientDetailsFields'

interface IssueLicenseTabProps {
    clinics: AdminClinicOptionDTO[]
    plans: AdminPlanOptionDTO[]
    onIssued: (result: {
        orderNumber: string
        clinicName: string
        subscriptionId: string
        planName: string | null
        contactWhatsapp: string | null
        licenseToken: string
        expiresAt: string
    }) => void
    onRefresh: () => void
}

export function IssueLicenseTab({
    clinics,
    plans,
    onIssued,
    onRefresh,
}: IssueLicenseTabProps) {
    const [selectedClinicId, setSelectedClinicId] = useState<string>('')
    const [subscriptionId, setSubscriptionId] = useState('')
    const [durationPreset, setDurationPreset] = useState<LicenseDurationPreset>('6_months')
    const [customExpiresDate, setCustomExpiresDate] = useState('')
    const [planSlug, setPlanSlug] = useState<string>(
        plans.find((p) => p.slug === 'growth-6-month')?.slug || plans[0]?.slug || 'growth-6-month',
    )
    const [planName, setPlanName] = useState<string>('Growth 6-Month')
    const [stackOnExistingExpiry, setStackOnExistingExpiry] = useState(true)
    const [clientDetails, setClientDetails] = useState<ClientDetailsFormValue>(EMPTY_CLIENT_DETAILS)
    const [formError, setFormError] = useState<string | null>(null)
    const [isSubmitting, startSubmit] = useTransition()

    function handleSelectClinic(clinicId: string) {
        setSelectedClinicId(clinicId)
        const clinic = clinics.find((c) => c.id === clinicId)
        if (!clinic) return
        if (clinic.installationId) {
            setSubscriptionId(clinic.installationId)
        }
        setClientDetails((prev) => ({
            ...prev,
            clinicName: prev.clinicName || clinic.name,
        }))
    }

    function handleSelectPreset(preset: LicenseDurationPreset) {
        setDurationPreset(preset)
        const option = LICENSE_DURATION_PRESETS.find((item) => item.value === preset)
        if (!option) return
        const matchedPlan = plans.find((p) => p.slug === option.defaultPlanSlug)
        if (matchedPlan) {
            setPlanSlug(matchedPlan.slug)
            setPlanName(preset === 'custom' ? option.defaultPlanName : matchedPlan.name)
        } else {
            setPlanName(option.defaultPlanName)
        }
    }

    function handleSubmit(event: React.FormEvent) {
        event.preventDefault()
        setFormError(null)

        const normalizedId = normalizeSubscriptionId(subscriptionId)
        if (!normalizedId) {
            setFormError('Enter a Subscription ID or select a hospital.')
            return
        }

        startSubmit(async () => {
            const res = await issueManualClinicLicense({
                clinicId: selectedClinicId || undefined,
                subscriptionId: normalizedId,
                durationPreset,
                customExpiresDate: durationPreset === 'custom' ? customExpiresDate : undefined,
                planSlug,
                planName,
                stackOnExistingExpiry,
                clientDetails,
            })

            if (!res.success) {
                setFormError(res.error)
                toast.error(res.error)
                return
            }

            toast.success(`Issued manual license for ${res.clinicName}`)
            onIssued({
                orderNumber: 'MANUAL-ISSUE',
                clinicName: res.clinicName,
                subscriptionId: res.subscriptionId,
                planName: res.planName,
                contactWhatsapp: res.contactWhatsapp,
                licenseToken: res.licenseToken,
                expiresAt: res.expiresAt,
            })
            setClientDetails(EMPTY_CLIENT_DETAILS())
            setCustomExpiresDate('')
            onRefresh()
        })
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Issue License</CardTitle>
                <CardDescription>
                    Manually sign an ECDSA P-256 activation key for any registered hospital or Subscription ID.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <form onSubmit={handleSubmit} className="space-y-6">
                    {formError ? (
                        <div
                            role="alert"
                            className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
                        >
                            {formError}
                        </div>
                    ) : null}

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="min-w-0 space-y-1.5">
                            <Label htmlFor="issue-clinic-select">Select Registered Hospital (Optional)</Label>
                            <Select
                                value={selectedClinicId || undefined}
                                onValueChange={handleSelectClinic}
                                disabled={isSubmitting}
                            >
                                <SelectTrigger id="issue-clinic-select" className="w-full min-w-0">
                                    <SelectValue placeholder="Choose hospital to auto-fill Subscription ID" />
                                </SelectTrigger>
                                <SelectContent>
                                    {clinics.map((clinic) => (
                                        <SelectItem key={clinic.id} value={clinic.id}>
                                            {clinic.name}
                                            {clinic.installationId ? ` — ${clinic.installationId}` : ''}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="issue-subscription-id">Subscription ID</Label>
                            <Input
                                id="issue-subscription-id"
                                value={subscriptionId}
                                onChange={(e) => setSubscriptionId(e.target.value.toUpperCase())}
                                placeholder="DPRO-INST-XXXX-XXXX-XXXX"
                                className="font-mono"
                                maxLength={24}
                                disabled={isSubmitting}
                                required
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label>Duration</Label>
                        <div className="flex flex-wrap gap-2">
                            {LICENSE_DURATION_PRESETS.map((option) => {
                                const isActive = durationPreset === option.value
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        disabled={isSubmitting}
                                        onClick={() => handleSelectPreset(option.value)}
                                        className={cn(
                                            'rounded-full border px-4 py-1.5 text-sm font-medium transition-colors',
                                            isActive
                                                ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                                                : 'border-border bg-background text-foreground hover:bg-accent',
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                )
                            })}
                        </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        {durationPreset === 'custom' ? (
                            <div className="space-y-1.5">
                                <Label htmlFor="issue-custom-date">Custom Expiry Date (IST end of day)</Label>
                                <Input
                                    id="issue-custom-date"
                                    type="date"
                                    value={customExpiresDate}
                                    onChange={(e) => setCustomExpiresDate(e.target.value)}
                                    disabled={isSubmitting}
                                    required
                                />
                            </div>
                        ) : (
                            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                                <div className="space-y-0.5 pr-3">
                                    <Label htmlFor="issue-stack-expiry" className="text-sm font-medium">
                                        Stack onto existing expiry
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Extends from the hospital&apos;s current expiry date if still active.
                                    </p>
                                </div>
                                <Switch
                                    id="issue-stack-expiry"
                                    checked={stackOnExistingExpiry}
                                    onCheckedChange={setStackOnExistingExpiry}
                                    disabled={isSubmitting}
                                />
                            </div>
                        )}

                        <div className="min-w-0 space-y-1.5">
                            <Label htmlFor="issue-plan-tier">Quota Tier (Plan)</Label>
                            <Select
                                value={planSlug}
                                onValueChange={(slug) => {
                                    setPlanSlug(slug)
                                    const plan = plans.find((p) => p.slug === slug)
                                    if (plan && durationPreset !== 'custom') {
                                        setPlanName(plan.name)
                                    }
                                }}
                                disabled={isSubmitting}
                            >
                                <SelectTrigger id="issue-plan-tier" className="w-full min-w-0">
                                    <SelectValue placeholder="Select quota tier" />
                                </SelectTrigger>
                                <SelectContent>
                                    {plans.map((plan) => (
                                        <SelectItem key={plan.id} value={plan.slug}>
                                            {plan.name} ({plan.durationDays}d)
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5 sm:col-span-2">
                            <Label htmlFor="issue-plan-name">Plan Name (Display / WhatsApp Label)</Label>
                            <Input
                                id="issue-plan-name"
                                value={planName}
                                onChange={(e) => setPlanName(e.target.value)}
                                placeholder="e.g., Growth 6-Month"
                                maxLength={120}
                                disabled={isSubmitting}
                            />
                        </div>
                    </div>

                    <ClientDetailsFields
                        idPrefix="issue"
                        value={clientDetails}
                        onChange={setClientDetails}
                        disabled={isSubmitting}
                    />

                    <div className="flex justify-end">
                        <Button type="submit" disabled={isSubmitting} className="w-full sm:w-auto">
                            {isSubmitting ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                                <KeyRound className="mr-2 h-4 w-4" />
                            )}
                            Generate License Key
                        </Button>
                    </div>
                </form>
            </CardContent>
        </Card>
    )
}
