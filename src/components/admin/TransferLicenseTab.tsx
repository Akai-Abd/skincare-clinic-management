'use client'

import { useMemo, useState, useTransition } from 'react'
import { ArrowRightLeft, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
    transferClinicLicense,
    type AdminClinicLicenseDTO,
} from '@/actions/platform-admin'
import {
    normalizeSubscriptionId,
    type LicenseTransferPolicy,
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
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import {
    ClientDetailsFields,
    EMPTY_CLIENT_DETAILS,
    type ClientDetailsFormValue,
} from './ClientDetailsFields'

interface TransferLicenseTabProps {
    licenses: AdminClinicLicenseDTO[]
    referenceNowMs: number
    onIssued: (result: {
        orderNumber: string
        clinicName: string
        subscriptionId: string
        planName: string | null
        contactWhatsapp: string | null
        licenseToken: string
        expiresAt: string
        subscriptionWarning?: string | null
    }) => void
    onRefresh: () => void
}

export function TransferLicenseTab({
    licenses,
    referenceNowMs,
    onIssued,
    onRefresh,
}: TransferLicenseTabProps) {
    const [sourceMode, setSourceMode] = useState<'existing' | 'token'>('existing')
    const [sourceLicenseId, setSourceLicenseId] = useState('')
    const [sourceLicenseToken, setSourceLicenseToken] = useState('')
    const [newSubscriptionId, setNewSubscriptionId] = useState('')
    const [transferPolicy, setTransferPolicy] = useState<LicenseTransferPolicy>('keep_original')
    const [clientDetails, setClientDetails] = useState<ClientDetailsFormValue>(EMPTY_CLIENT_DETAILS)
    const [formError, setFormError] = useState<string | null>(null)
    const [isSubmitting, startSubmit] = useTransition()

    const activeLicenses = useMemo(
        () =>
            licenses.filter((license) => {
                if (license.revokedAt) return false
                const expiresMs = Date.parse(license.expiresAt)
                return Number.isFinite(expiresMs) && expiresMs > referenceNowMs
            }),
        [licenses, referenceNowMs],
    )

    function handleSelectSourceLicense(licenseId: string) {
        setSourceLicenseId(licenseId)
        const selected = activeLicenses.find((l) => l.id === licenseId)
        if (!selected) return
        setClientDetails((prev) => ({
            clinicName: prev.clinicName || selected.clinicName,
            clientName: prev.clientName || selected.clientMetadata.clientName || '',
            phone: prev.phone || selected.contactWhatsapp || '',
            payment: prev.payment || selected.clientMetadata.payment || '',
            address: prev.address || selected.clientMetadata.address || '',
            notes: prev.notes,
        }))
    }

    function handleSubmit(event: React.FormEvent) {
        event.preventDefault()
        setFormError(null)

        startSubmit(async () => {
            const res = await transferClinicLicense({
                sourceMode,
                sourceLicenseId: sourceMode === 'existing' ? sourceLicenseId : undefined,
                sourceLicenseToken: sourceMode === 'token' ? sourceLicenseToken : undefined,
                newSubscriptionId: normalizeSubscriptionId(newSubscriptionId),
                transferPolicy,
                clientDetails,
            })

            if (!res.success) {
                setFormError(res.error)
                toast.error(res.error)
                return
            }

            if (res.subscriptionWarning) {
                toast.warning('License transferred with a subscription sync warning — review the alert in the modal.')
            } else {
                toast.success(`Transferred license to ${res.subscriptionId} and revoked the old key`)
            }
            onIssued({
                orderNumber: 'TRANSFER',
                clinicName: res.clinicName,
                subscriptionId: res.subscriptionId,
                planName: res.planName,
                contactWhatsapp: res.contactWhatsapp,
                licenseToken: res.licenseToken,
                expiresAt: res.expiresAt,
                subscriptionWarning: res.subscriptionWarning,
            })
            setSourceLicenseId('')
            setSourceLicenseToken('')
            setNewSubscriptionId('')
            setClientDetails(EMPTY_CLIENT_DETAILS())
            onRefresh()
        })
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Transfer License</CardTitle>
                <CardDescription>
                    Revoke an active license key and issue a replacement bound to a new Subscription ID.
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

                    <div className="space-y-2">
                        <Label>Source License Verification</Label>
                        <div className="flex flex-wrap gap-2">
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => setSourceMode('existing')}
                                className={cn(
                                    'rounded-full border px-4 py-1.5 text-sm font-medium transition-colors',
                                    sourceMode === 'existing'
                                        ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                                        : 'border-border bg-background text-foreground hover:bg-accent',
                                )}
                            >
                                Select Active License
                            </button>
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => setSourceMode('token')}
                                className={cn(
                                    'rounded-full border px-4 py-1.5 text-sm font-medium transition-colors',
                                    sourceMode === 'token'
                                        ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                                        : 'border-border bg-background text-foreground hover:bg-accent',
                                )}
                            >
                                Paste Existing Key (DPRO1)
                            </button>
                        </div>
                    </div>

                    {sourceMode === 'existing' ? (
                        <div className="min-w-0 space-y-1.5">
                            <Label htmlFor="transfer-source-license">Active License to Replace</Label>
                            <Select
                                value={sourceLicenseId || undefined}
                                onValueChange={handleSelectSourceLicense}
                                disabled={isSubmitting}
                            >
                                <SelectTrigger id="transfer-source-license" className="w-full min-w-0">
                                    <SelectValue
                                        placeholder={
                                            activeLicenses.length > 0
                                                ? 'Select an active license record'
                                                : 'No active licenses available'
                                        }
                                    />
                                </SelectTrigger>
                                <SelectContent>
                                    {activeLicenses.map((license) => (
                                        <SelectItem key={license.id} value={license.id}>
                                            {license.clinicName} · {license.installationId} ({license.planSlug ?? 'plan'})
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            <Label htmlFor="transfer-source-token">Existing Signed License Key</Label>
                            <Textarea
                                id="transfer-source-token"
                                rows={4}
                                value={sourceLicenseToken}
                                onChange={(e) => setSourceLicenseToken(e.target.value)}
                                placeholder="DPRO1.<payload>.<signature>"
                                className="font-mono text-xs break-all"
                                disabled={isSubmitting}
                                required
                            />
                        </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label htmlFor="transfer-new-subscription-id">New Subscription ID</Label>
                            <Input
                                id="transfer-new-subscription-id"
                                value={newSubscriptionId}
                                onChange={(e) => setNewSubscriptionId(e.target.value.toUpperCase())}
                                placeholder="DPRO-INST-XXXX-XXXX-XXXX"
                                className="font-mono"
                                maxLength={24}
                                disabled={isSubmitting}
                                required
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label>Transfer Policy</Label>
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => setTransferPolicy('keep_original')}
                                    className={cn(
                                        'rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                                        transferPolicy === 'keep_original'
                                            ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                                            : 'border-border bg-background text-foreground hover:bg-accent',
                                    )}
                                >
                                    Keep original expiry
                                </button>
                                <button
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => setTransferPolicy('reset_remaining')}
                                    className={cn(
                                        'rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                                        transferPolicy === 'reset_remaining'
                                            ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                                            : 'border-border bg-background text-foreground hover:bg-accent',
                                    )}
                                >
                                    Reset (remaining days from now)
                                </button>
                            </div>
                        </div>
                    </div>

                    <ClientDetailsFields
                        idPrefix="transfer"
                        value={clientDetails}
                        onChange={setClientDetails}
                        disabled={isSubmitting}
                    />

                    <div className="flex justify-end">
                        <Button type="submit" disabled={isSubmitting} className="w-full sm:w-auto">
                            {isSubmitting ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                                <ArrowRightLeft className="mr-2 h-4 w-4" />
                            )}
                            Issue Replacement Key
                        </Button>
                    </div>
                </form>
            </CardContent>
        </Card>
    )
}
