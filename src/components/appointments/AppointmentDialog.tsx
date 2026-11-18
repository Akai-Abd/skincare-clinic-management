"use client"

import { useState, useEffect } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { format } from "date-fns"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { createClient } from "@/lib/supabase/client"
import { createAppointment, updateAppointment, deleteAppointment } from "@/actions/appointments"
import { Appointment } from "@/types"

const appointmentSchema = z.object({
    patient_id: z.string().min(1, "Patient is required"),
    doctor_id: z.string().optional(),
    appointment_date: z.string().min(1, "Date is required"),
    appointment_time: z.string().min(1, "Time is required"),
    duration: z.coerce.number().min(5, "Duration must be at least 5 minutes"),
    type: z.string().min(1, "Type is required"),
    status: z.enum(['scheduled', 'completed', 'cancelled', 'no-show']),
    notes: z.string().optional(),
})

type AppointmentFormValues = z.infer<typeof appointmentSchema>

interface PatientSelectOption {
    id: string
    full_name: string
}

interface AppointmentDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    initialDate?: Date
    initialAppointment?: Appointment | null // If editing
    onSuccess?: () => void
}

export function AppointmentDialog({
    open,
    onOpenChange,
    initialDate,
    initialAppointment,
    onSuccess
}: AppointmentDialogProps) {
    const router = useRouter()
    const [loading, setLoading] = useState(false)
    const [patients, setPatients] = useState<PatientSelectOption[]>([])

    // Fetch patients
    useEffect(() => {
        if (open) {
            const supabase = createClient()
            const fetchPatients = async () => {
                const { data } = await supabase.from('patients').select('id, full_name').order('full_name')
                if (data) setPatients(data)
            }
            fetchPatients()
        }
    }, [open])

    const form = useForm<AppointmentFormValues>({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        resolver: zodResolver(appointmentSchema) as any,
        defaultValues: {
            patient_id: "",
            appointment_date: initialDate ? format(initialDate, "yyyy-MM-dd") : format(new Date(), "yyyy-MM-dd"),
            appointment_time: initialDate ? format(initialDate, "HH:mm") : "09:00",
            duration: 30,
            type: "Consultation",
            status: "scheduled",
            notes: "",
        },
    })

    // Update form when editing
    useEffect(() => {
        if (initialAppointment) {
            form.reset({
                patient_id: initialAppointment.patient_id,
                doctor_id: initialAppointment.doctor_id,
                appointment_date: initialAppointment.appointment_date,
                appointment_time: initialAppointment.appointment_time, // Ensure this is HH:mm
                duration: initialAppointment.duration || 30,
                type: initialAppointment.type || "Consultation",
                status: (initialAppointment.status as AppointmentFormValues['status']) || "scheduled",
                notes: initialAppointment.notes || "",
            })
        } else if (initialDate) {
            form.reset({
                ...form.getValues(),
                appointment_date: format(initialDate, "yyyy-MM-dd"),
                appointment_time: format(initialDate, "HH:mm"),
            })
        }
    }, [initialAppointment, initialDate, form])

    async function onSubmit(data: AppointmentFormValues) {
        setLoading(true)
        try {
            if (initialAppointment) {
                const res = await updateAppointment(initialAppointment.id, data)
                if (res?.error) throw new Error(res.error)
                toast.success("Appointment updated")
            } else {
                const res = await createAppointment(data)
                if (res?.error) throw new Error(res.error)
                toast.success("Appointment scheduled")
            }
            onOpenChange(false)
            if (onSuccess) onSuccess()
            router.refresh()
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : "Failed to save appointment"
            toast.error(msg)
        } finally {
            setLoading(false)
        }
    }

    async function handleDelete() {
        if (!initialAppointment) return
        if (!confirm("Are you sure you want to cancel/delete this appointment?")) return

        setLoading(true)
        try {
            const res = await deleteAppointment(initialAppointment.id)
            if (res?.error) throw new Error(res.error)
            toast.success("Appointment deleted")
            onOpenChange(false)
            if (onSuccess) onSuccess()
            router.refresh()
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : "Failed to delete appointment"
            toast.error(msg)
        } finally {
            setLoading(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[425px]">
                <DialogHeader>
                    <DialogTitle>{initialAppointment ? "Edit Appointment" : "New Appointment"}</DialogTitle>
                    <DialogDescription>
                        {initialAppointment ? "Update appointment details." : "Schedule a new appointment."}
                    </DialogDescription>
                </DialogHeader>
                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                        <FormField
                            control={form.control}
                            name="patient_id"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Patient</FormLabel>
                                    <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                                        <FormControl>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Select patient" />
                                            </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                            {patients.map(p => (
                                                <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <div className="grid grid-cols-2 gap-4">
                            <FormField
                                control={form.control}
                                name="appointment_date"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Date</FormLabel>
                                        <FormControl>
                                            <Input type="date" {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <FormField
                                control={form.control}
                                name="appointment_time"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Time</FormLabel>
                                        <FormControl>
                                            <Input type="time" {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <FormField
                                control={form.control}
                                name="duration"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Duration (min)</FormLabel>
                                        <FormControl>
                                            <Input type="number" {...field} step={5} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <FormField
                                control={form.control}
                                name="type"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Type</FormLabel>
                                        <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                                            <FormControl>
                                                <SelectTrigger>
                                                    <SelectValue placeholder="Select type" />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent>
                                                <SelectItem value="Consultation">Consultation</SelectItem>
                                                <SelectItem value="Treatment">Treatment</SelectItem>
                                                <SelectItem value="Follow-up">Follow-up</SelectItem>
                                            </SelectContent>
                                        </Select>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>

                        {initialAppointment && (
                            <FormField
                                control={form.control}
                                name="status"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Status</FormLabel>
                                        <Select onValueChange={field.onChange} defaultValue={field.value} value={field.value}>
                                            <FormControl>
                                                <SelectTrigger>
                                                    <SelectValue placeholder="Select status" />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent>
                                                <SelectItem value="scheduled">Scheduled</SelectItem>
                                                <SelectItem value="completed">Completed</SelectItem>
                                                <SelectItem value="cancelled">Cancelled</SelectItem>
                                                <SelectItem value="no-show">No Show</SelectItem>
                                            </SelectContent>
                                        </Select>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        )}

                        <FormField
                            control={form.control}
                            name="notes"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Notes</FormLabel>
                                    <FormControl>
                                        <Textarea {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <DialogFooter className="gap-2">
                            {initialAppointment && (
                                <Button type="button" variant="destructive" onClick={handleDelete} disabled={loading}>
                                    Delete
                                </Button>
                            )}
                            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={loading}>
                                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                {initialAppointment ? "Update" : "Schedule"}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    )
}
