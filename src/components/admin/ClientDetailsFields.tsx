'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export interface ClientDetailsFormValue {
    clinicName: string
    clientName: string
    phone: string
    payment: string
    address: string
    notes: string
}

interface ClientDetailsFieldsProps {
    idPrefix: string
    value: ClientDetailsFormValue
    onChange: (next: ClientDetailsFormValue) => void
    disabled?: boolean
}

export function EMPTY_CLIENT_DETAILS(): ClientDetailsFormValue {
    return {
        clinicName: '',
        clientName: '',
        phone: '',
        payment: '',
        address: '',
        notes: '',
    }
}

export function ClientDetailsFields({
    idPrefix,
    value,
    onChange,
    disabled = false,
}: ClientDetailsFieldsProps) {
    function update<K extends keyof ClientDetailsFormValue>(key: K, fieldVal: string) {
        onChange({ ...value, [key]: fieldVal })
    }

    return (
        <div className="space-y-4 rounded-lg border border-border bg-muted/40 p-4">
            <div>
                <h4 className="text-sm font-medium text-foreground">Client Details</h4>
                <p className="text-xs text-muted-foreground">
                    Stored privately for operator history, CSV backup, and 1-click WhatsApp delivery. Never signed into the license payload.
                </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <Label htmlFor={`${idPrefix}-clinic-name`}>Clinic / Hospital Name</Label>
                    <Input
                        id={`${idPrefix}-clinic-name`}
                        value={value.clinicName}
                        onChange={(e) => update('clinicName', e.target.value)}
                        placeholder="e.g., City Care Hospital"
                        maxLength={120}
                        disabled={disabled}
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={`${idPrefix}-client-name`}>Client Name</Label>
                    <Input
                        id={`${idPrefix}-client-name`}
                        value={value.clientName}
                        onChange={(e) => update('clientName', e.target.value)}
                        placeholder="e.g., Dr. Priya Sharma"
                        maxLength={120}
                        disabled={disabled}
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={`${idPrefix}-phone`}>Phone / Contact (WhatsApp)</Label>
                    <Input
                        id={`${idPrefix}-phone`}
                        value={value.phone}
                        onChange={(e) => update('phone', e.target.value)}
                        placeholder="+91 98765 43210"
                        maxLength={24}
                        disabled={disabled}
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={`${idPrefix}-payment`}>Payment Reference</Label>
                    <Input
                        id={`${idPrefix}-payment`}
                        value={value.payment}
                        onChange={(e) => update('payment', e.target.value)}
                        placeholder="e.g., ₹4,999 UPI / Bank Transfer"
                        maxLength={120}
                        disabled={disabled}
                    />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor={`${idPrefix}-address`}>Address</Label>
                    <Input
                        id={`${idPrefix}-address`}
                        value={value.address}
                        onChange={(e) => update('address', e.target.value)}
                        placeholder="City, State"
                        maxLength={400}
                        disabled={disabled}
                    />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor={`${idPrefix}-notes`}>Notes</Label>
                    <Textarea
                        id={`${idPrefix}-notes`}
                        rows={2}
                        value={value.notes}
                        onChange={(e) => update('notes', e.target.value)}
                        placeholder="Internal operator note (optional)"
                        maxLength={500}
                        disabled={disabled}
                    />
                </div>
            </div>
        </div>
    )
}
