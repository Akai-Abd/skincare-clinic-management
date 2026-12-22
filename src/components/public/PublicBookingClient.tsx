'use client'

import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import {
    createPublicBooking,
    getPublicBookedSlots,
    type PublicClinicInfo,
} from '@/actions/public-flows'
import { toast } from 'sonner'
import { Calendar, CheckCircle2, Clock, Loader2 } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'

const CANDIDATE_SLOTS = [
    '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
    '12:00', '12:30', '14:00', '14:30', '15:00', '15:30',
    '16:00', '16:30', '17:00', '17:30', '18:00', '18:30',
]

export function PublicBookingClient({ clinic }: { clinic: PublicClinicInfo }) {
    const todayIso = new Date().toISOString().slice(0, 10)
    const [doctorId, setDoctorId] = useState(clinic.doctors[0]?.id || '')
    const [date, setDate] = useState(todayIso)
    const [bookedSlots, setBookedSlots] = useState<{ appointment_time: string; duration: number }[]>([])
    const [loadingSlots, setLoadingSlots] = useState(false)
    const [selectedTime, setSelectedTime] = useState('')
    const [name, setName] = useState('')
    const [phone, setPhone] = useState('')
    const [email, setEmail] = useState('')
    const [notes, setNotes] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [confirmation, setConfirmation] = useState<{
        token_number?: number
        appointment_date?: string
        appointment_time?: string
    } | null>(null)

    useEffect(() => {
        if (!doctorId || !date) return
        let cancelled = false
        setLoadingSlots(true)
        getPublicBookedSlots(clinic.slug, doctorId, date)
            .then(slots => {
                if (!cancelled) {
                    setBookedSlots(slots)
                    setSelectedTime('')
                }
            })
            .finally(() => {
                if (!cancelled) setLoadingSlots(false)
            })
        return () => {
            cancelled = true
        }
    }, [clinic.slug, doctorId, date])

    function isSlotBooked(slot: string): boolean {
        const [sh, sm] = slot.split(':').map(Number)
        const sStart = sh * 60 + sm
        const sEnd = sStart + 30
        return bookedSlots.some(b => {
            const [bh, bm] = b.appointment_time.split(':').map(Number)
            const bStart = bh * 60 + bm
            const bEnd = bStart + (Number(b.duration) || 30)
            return sStart < bEnd && bStart < sEnd
        })
    }

    async function handleBook(e: React.FormEvent) {
        e.preventDefault()
        if (!doctorId || !selectedTime) {
            toast.error('Please pick a doctor and an available time slot')
            return
        }
        setSubmitting(true)
        try {
            const res = await createPublicBooking({
                slug: clinic.slug,
                doctor_id: doctorId,
                patient_name: name,
                patient_phone: phone,
                patient_email: email,
                appointment_date: date,
                appointment_time: selectedTime,
                duration: 30,
                notes,
            })
            if (!res.success) {
                toast.error(res.error || 'Could not book appointment')
                return
            }
            setConfirmation({
                token_number: res.token_number,
                appointment_date: res.appointment_date,
                appointment_time: res.appointment_time?.slice(0, 5),
            })
            toast.success('Appointment confirmed!')
        } finally {
            setSubmitting(false)
        }
    }

    if (confirmation) {
        return (
            <Card className="w-full max-w-md text-center">
                <CardHeader>
                    <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                    <CardTitle>Booking Confirmed!</CardTitle>
                    <CardDescription>{clinic.name}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                    <p>Date: <strong>{confirmation.appointment_date}</strong></p>
                    <p>Time: <strong>{confirmation.appointment_time}</strong></p>
                    {confirmation.token_number && (
                        <Badge className="mt-2">Queue Token #{confirmation.token_number}</Badge>
                    )}
                    <p className="text-xs text-muted-foreground pt-3">
                        Please arrive 10 minutes before your scheduled slot.
                    </p>
                </CardContent>
            </Card>
        )
    }

    return (
        <Card className="w-full max-w-xl">
            <CardHeader>
                <div className="flex items-center justify-between">
                    <Badge variant="outline">{APP_BRAND.name}</Badge>
                    <Calendar className="w-5 h-5 text-teal-500" />
                </div>
                <CardTitle className="text-2xl pt-2">{clinic.name}</CardTitle>
                <CardDescription>
                    {[clinic.address, clinic.city].filter(Boolean).join(', ') || 'Book your consultation online'} ({clinic.timezone})
                </CardDescription>
            </CardHeader>
            <CardContent>
                {clinic.doctors.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-6 text-center">
                        Online booking is currently unavailable because no doctors are accepting online slots.
                    </p>
                ) : (
                    <form onSubmit={handleBook} className="space-y-5">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label>Doctor</Label>
                                <Select value={doctorId} onValueChange={setDoctorId}>
                                    <SelectTrigger><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        {clinic.doctors.map(d => (
                                            <SelectItem key={d.id} value={d.id}>
                                                {d.full_name} ({d.specialization})
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="bk-date">Date</Label>
                                <Input
                                    id="bk-date"
                                    type="date"
                                    min={todayIso}
                                    value={date}
                                    onChange={e => setDate(e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label className="flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5" /> Available Time Slots
                                {loadingSlots && <Loader2 className="w-3.5 h-3.5 animate-spin ml-1" />}
                            </Label>
                            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                                {CANDIDATE_SLOTS.map(slot => {
                                    const occupied = isSlotBooked(slot)
                                    const active = selectedTime === slot
                                    return (
                                        <button
                                            key={slot}
                                            type="button"
                                            disabled={occupied}
                                            onClick={() => setSelectedTime(slot)}
                                            className={cn(
                                                'py-2 rounded-md border text-xs font-medium transition-colors',
                                                occupied
                                                    ? 'bg-muted text-muted-foreground line-through cursor-not-allowed opacity-50'
                                                    : active
                                                        ? 'border-teal-500 bg-teal-500/15 text-teal-400'
                                                        : 'hover:border-teal-500/50'
                                            )}
                                        >
                                            {slot}
                                        </button>
                                    )
                                })}
                            </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="bk-name">Full Name *</Label>
                                <Input id="bk-name" required value={name} onChange={e => setName(e.target.value)} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="bk-phone">Phone *</Label>
                                <Input id="bk-phone" required placeholder="+91 98765 43210" value={phone} onChange={e => setPhone(e.target.value)} />
                            </div>
                            <div className="space-y-1.5 sm:col-span-2">
                                <Label htmlFor="bk-email">Email (for Patient Portal access)</Label>
                                <Input id="bk-email" type="email" value={email} onChange={e => setEmail(e.target.value)} />
                            </div>
                            <div className="space-y-1.5 sm:col-span-2">
                                <Label htmlFor="bk-notes">Reason for visit</Label>
                                <Textarea id="bk-notes" rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
                            </div>
                        </div>

                        <Button type="submit" className="w-full" disabled={submitting || !selectedTime}>
                            {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                            Confirm Appointment
                        </Button>
                    </form>
                )}
            </CardContent>
        </Card>
    )
}
