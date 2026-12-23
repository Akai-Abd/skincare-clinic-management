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
import { cn, formatDateInTimeZone } from '@/lib/utils'

const DEFAULT_START_HOUR = 9
const DEFAULT_END_HOUR = 18
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

function parseMinutes(hhmm: string): number | null {
    const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim())
    if (!match) return null
    const h = Number(match[1])
    const m = Number(match[2])
    if (h < 0 || h > 23 || m < 0 || m > 59) return null
    return h * 60 + m
}

function formatMinutes(total: number): string {
    const h = Math.floor(total / 60)
    const m = total % 60
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function getDayWorkingWindows(
    workingHours: Record<string, unknown> | undefined,
    dateStr: string
): { start: number; end: number }[] | null {
    if (!workingHours || Object.keys(workingHours).length === 0) return null
    const parsed = new Date(`${dateStr}T12:00:00Z`)
    if (Number.isNaN(parsed.getTime())) return null
    const dayKey = DAY_KEYS[parsed.getUTCDay()]
    const dayCfg = workingHours[dayKey] ?? workingHours[dayKey.toUpperCase()]
    if (dayCfg === false || dayCfg === null) return []
    if (dayCfg === undefined) return null

    if (typeof dayCfg === 'object') {
        const cfg = dayCfg as { closed?: boolean; start?: string; end?: string; slots?: { start: string; end: string }[] }
        if (cfg.closed) return []
        if (Array.isArray(cfg.slots)) {
            return cfg.slots
                .map(s => {
                    const start = parseMinutes(String(s.start || ''))
                    const end = parseMinutes(String(s.end || ''))
                    return start !== null && end !== null && end > start ? { start, end } : null
                })
                .filter((w): w is { start: number; end: number } => Boolean(w))
        }
        if (cfg.start && cfg.end) {
            const start = parseMinutes(cfg.start)
            const end = parseMinutes(cfg.end)
            if (start !== null && end !== null && end > start) return [{ start, end }]
        }
    }
    return null
}

function generateCandidateSlots(
    slotDuration: number,
    workingHours: Record<string, unknown> | undefined,
    dateStr: string,
    bookingSettings?: PublicClinicInfo['booking_settings']
): string[] {
    const step = Math.max(10, Math.min(120, Number(slotDuration) || 30))
    const customWindows = getDayWorkingWindows(workingHours, dateStr)
    if (customWindows && customWindows.length === 0) return []

    let windows = customWindows
    if (!windows) {
        const bs = bookingSettings || {}
        const startMin = typeof bs.start_time === 'string' ? parseMinutes(bs.start_time) : null
        const endMin = typeof bs.end_time === 'string' ? parseMinutes(bs.end_time) : null
        if (startMin !== null && endMin !== null && endMin > startMin) {
            windows = [{ start: startMin, end: endMin }]
        } else {
            windows = [
                { start: DEFAULT_START_HOUR * 60, end: 13 * 60 },
                { start: 14 * 60, end: (DEFAULT_END_HOUR + 1) * 60 },
            ]
        }
    }

    const slots: string[] = []
    for (const w of windows) {
        for (let t = w.start; t + step <= w.end; t += step) {
            slots.push(formatMinutes(t))
        }
    }
    return slots
}

export function PublicBookingClient({ clinic }: { clinic: PublicClinicInfo }) {
    const todayIso = formatDateInTimeZone(new Date(), clinic.timezone)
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

    const selectedDoctor = clinic.doctors.find(d => d.id === doctorId) ?? clinic.doctors[0]
    const slotDuration = Math.max(
        10,
        Math.min(
            120,
            Number(selectedDoctor?.slot_duration_minutes) ||
                Number(clinic.booking_settings?.default_slot_duration_minutes) ||
                30
        )
    )
    const candidateSlots = generateCandidateSlots(
        slotDuration,
        selectedDoctor?.working_hours,
        date,
        clinic.booking_settings
    )
    const bookingEnabled = clinic.booking_settings?.enabled !== false

    useEffect(() => {
        if (!doctorId || !date) return
        let cancelled = false
        setSelectedTime('')
        setLoadingSlots(true)
        getPublicBookedSlots(clinic.slug, doctorId, date)
            .then(slots => {
                if (!cancelled) {
                    setBookedSlots(slots)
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
        const sEnd = sStart + slotDuration
        return bookedSlots.some(b => {
            const [bh, bm] = b.appointment_time.split(':').map(Number)
            const bStart = bh * 60 + bm
            const bEnd = bStart + (Number(b.duration) || slotDuration)
            return sStart < bEnd && bStart < sEnd
        })
    }

    async function handleBook(e: React.FormEvent) {
        e.preventDefault()
        if (!doctorId || !selectedTime || loadingSlots) {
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
                duration: slotDuration,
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
                {!bookingEnabled || clinic.doctors.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-6 text-center">
                        Online booking is currently unavailable for this hospital.
                    </p>
                ) : (
                    <form onSubmit={handleBook} className="space-y-5">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label>Doctor</Label>
                                <Select value={doctorId} onValueChange={setDoctorId}>
                                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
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
                                <Clock className="w-3.5 h-3.5" /> Available Time Slots ({slotDuration} min)
                                {loadingSlots && <Loader2 className="w-3.5 h-3.5 animate-spin ml-1" />}
                            </Label>
                            {candidateSlots.length === 0 ? (
                                <p className="text-xs text-muted-foreground py-3 border rounded-md text-center">
                                    No consultation slots available on this date. Please choose another day.
                                </p>
                            ) : (
                                <div className="grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-6 gap-2">
                                    {candidateSlots.map(slot => {
                                        const occupied = isSlotBooked(slot)
                                        const active = selectedTime === slot
                                        return (
                                            <button
                                                key={slot}
                                                type="button"
                                                disabled={occupied}
                                                onClick={() => setSelectedTime(slot)}
                                                className={cn(
                                                    'py-2.5 sm:py-2 rounded-md border text-xs font-medium transition-colors',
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
                            )}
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
