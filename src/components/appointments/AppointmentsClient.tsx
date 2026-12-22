"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import Link from "next/link"
import { Plus, Calendar as CalendarIcon, List } from "lucide-react"
import { format, parseISO } from "date-fns"
import { CalendarView } from "./CalendarView"
import { AppointmentDialog } from "./AppointmentDialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { buildWhatsAppLink, getAppointmentReminderMessage } from "@/lib/whatsapp"
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon"

import { Appointment } from "@/types"

interface AppointmentsClientProps {
    appointments: Appointment[]
}

export function AppointmentsClient({ appointments }: AppointmentsClientProps) {
    const [view, setView] = useState<'list' | 'calendar'>('list')
    const [searchTerm, setSearchTerm] = useState('')
    const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null)
    const [dialogOpen, setDialogOpen] = useState(false)

    const filteredAppointments = appointments.filter(apt =>
        apt.patients?.full_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        apt.type?.toLowerCase().includes(searchTerm.toLowerCase())
    )

    return (
        <div className="flex flex-col gap-6 p-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Appointments</h1>
                    <p className="text-muted-foreground">Manage your schedule and patient visits.</p>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                    <Tabs value={view} onValueChange={(v) => setView(v as 'list' | 'calendar')}>
                        <TabsList>
                            <TabsTrigger value="list"><List className="h-4 w-4 mr-2" />List</TabsTrigger>
                            <TabsTrigger value="calendar"><CalendarIcon className="h-4 w-4 mr-2" />Calendar</TabsTrigger>
                        </TabsList>
                    </Tabs>
                    <Button asChild className="ml-auto sm:ml-0">
                        <Link href="/appointments/new">
                            <Plus className="mr-2 h-4 w-4" /> New Appointment
                        </Link>
                    </Button>
                </div>
            </div>

            {view === 'list' && (
                <>
                    <div className="flex items-center py-4">
                        <Input
                            placeholder="Search appointments..."
                            className="max-w-sm"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>

                    <div className="rounded-md border">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Date & Time</TableHead>
                                    <TableHead>Patient</TableHead>
                                    <TableHead>Reason</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredAppointments.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="h-24 text-center">
                                            No appointments found.
                                        </TableCell>
                                    </TableRow>
                                ) : (filteredAppointments.map((apt) => (
                                    <TableRow key={apt.id}>
                                        <TableCell>{format(parseISO(apt.appointment_date), "dd MMM yyyy")} {apt.appointment_time}</TableCell>
                                        <TableCell>
                                            <div className="font-medium">{apt.patients?.full_name}</div>
                                            <div className="text-xs text-muted-foreground">{apt.patients?.patient_code}</div>
                                        </TableCell>
                                        <TableCell>{apt.type}</TableCell>
                                        <TableCell className="capitalize">{apt.status}</TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex items-center justify-end gap-1">
                                                {apt.patients?.phone && apt.status === 'scheduled' && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 hover:bg-emerald-500/10 hover:scale-105 transition-all"
                                                        asChild
                                                        title="Send WhatsApp Reminder"
                                                    >
                                                        <a
                                                            href={buildWhatsAppLink(
                                                                apt.patients.phone,
                                                                getAppointmentReminderMessage({
                                                                    patientName: apt.patients.full_name || 'Patient',
                                                                    date: format(parseISO(apt.appointment_date), "dd MMM yyyy"),
                                                                    time: apt.appointment_time,
                                                                    type: apt.type,
                                                                })
                                                            )}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                        >
                                                            <WhatsAppIcon className="h-4.5 w-4.5" />
                                                        </a>
                                                    </Button>
                                                )}
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => {
                                                        setSelectedAppointment(apt)
                                                        setDialogOpen(true)
                                                    }}
                                                >
                                                    View
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                )))}
                            </TableBody>
                        </Table>
                    </div>
                </>
            )}

            {view === 'calendar' && (
                <CalendarView appointments={appointments} />
            )}

            <AppointmentDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                initialAppointment={selectedAppointment}
            />
        </div>
    )
}
