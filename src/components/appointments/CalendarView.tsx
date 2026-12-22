"use client"

import { useState, useSyncExternalStore } from "react"
import { Calendar, dateFnsLocalizer, Views, type View } from 'react-big-calendar'
import { format, parse, startOfWeek, getDay } from 'date-fns'
import { enUS } from 'date-fns/locale'
import 'react-big-calendar/lib/css/react-big-calendar.css'
import { AppointmentDialog } from "./AppointmentDialog"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Plus } from "lucide-react"

const locales = {
    'en-US': enUS,
}

const localizer = dateFnsLocalizer({
    format,
    parse,
    startOfWeek,
    getDay,
    locales,
})

import { Appointment } from "@/types"

interface CalendarEvent {
    id: string
    title: string
    start: Date
    end: Date
    resource: Appointment
    allDay: boolean
}

interface CalendarViewProps {
    appointments: Appointment[]
}

const MOBILE_QUERY = '(max-width: 767px)'

function subscribeToMobileQuery(callback: () => void) {
    const mq = window.matchMedia(MOBILE_QUERY)
    mq.addEventListener('change', callback)
    return () => mq.removeEventListener('change', callback)
}

function getMobileSnapshot() {
    return window.matchMedia(MOBILE_QUERY).matches
}

function getServerMobileSnapshot() {
    return false
}

export function CalendarView({ appointments }: CalendarViewProps) {
    const [dialogOpen, setDialogOpen] = useState(false)
    const [selectedDate, setSelectedDate] = useState<Date | undefined>(new Date())
    const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null)
    const isMobile = useSyncExternalStore(
        subscribeToMobileQuery,
        getMobileSnapshot,
        getServerMobileSnapshot
    )
    const [selectedView, setSelectedView] = useState<View | null>(null)
    const [currentDate, setCurrentDate] = useState<Date>(new Date())
    const currentView: View = selectedView ?? (isMobile ? Views.AGENDA : Views.MONTH)

    // Transform appointments for Big Calendar (skip malformed dates safely)
    const events: CalendarEvent[] = appointments
        .map(apt => {
            const timePart = apt.appointment_time ? apt.appointment_time.slice(0, 8) : '00:00:00'
            const start = new Date(`${apt.appointment_date}T${timePart}`)
            if (Number.isNaN(start.getTime())) return null
            const end = new Date(start.getTime() + (apt.duration || 30) * 60000)
            const patientName = apt.patients?.full_name || 'Unknown Patient'
            return {
                id: apt.id,
                title: `${patientName} - ${apt.type}`,
                start,
                end,
                resource: apt,
                allDay: false,
            }
        })
        .filter((e): e is CalendarEvent => e !== null)

    const handleSelectSlot = (slotInfo: { start: Date }) => {
        setSelectedDate(slotInfo.start)
        setSelectedAppointment(null)
        setDialogOpen(true)
    }

    const handleSelectEvent = (event: CalendarEvent) => {
        setSelectedAppointment({
            ...event.resource,
            appointment_date: format(event.start, 'yyyy-MM-dd'),
            appointment_time: format(event.start, 'HH:mm')
        })
        setDialogOpen(true)
    }

    return (
        <div className="min-h-[520px] h-[calc(100dvh-11rem)] md:h-[calc(100dvh-7.5rem)] flex flex-col space-y-3 sm:space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Appointments</h2>
                <Button
                    className="w-full sm:w-auto"
                    onClick={() => {
                        setSelectedDate(new Date())
                        setSelectedAppointment(null)
                        setDialogOpen(true)
                    }}
                >
                    <Plus className="mr-2 h-4 w-4" /> New Appointment
                </Button>
            </div>

            <Card className="flex-1 min-h-0 overflow-hidden">
                <CardContent className="p-2 sm:p-4 h-full min-h-[420px]">
                    <Calendar
                        localizer={localizer}
                        events={events}
                        startAccessor="start"
                        endAccessor="end"
                        style={{ height: '100%' }}
                        onSelectSlot={handleSelectSlot}
                        onSelectEvent={handleSelectEvent}
                        selectable
                        view={currentView}
                        onView={setSelectedView}
                        date={currentDate}
                        onNavigate={setCurrentDate}
                        defaultView={Views.MONTH}
                        views={[Views.MONTH, Views.WEEK, Views.DAY, Views.AGENDA]}
                        eventPropGetter={(event) => {
                            let backgroundColor = '#3174ad'
                            if (event.resource.status === 'completed') backgroundColor = '#10b981' // Green
                            if (event.resource.status === 'cancelled') backgroundColor = '#ef4444' // Red
                            if (event.resource.status === 'no-show') backgroundColor = '#6b7280' // Gray
                            return { style: { backgroundColor } }
                        }}
                    />
                </CardContent>
            </Card>

            <AppointmentDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                initialDate={selectedDate}
                initialAppointment={selectedAppointment}
                onSuccess={() => {
                    // Refresh data logic handled by router.refresh() in component
                }}
            />
        </div>
    )
}
