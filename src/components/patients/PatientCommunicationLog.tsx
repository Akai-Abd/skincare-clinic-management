"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Plus, Phone, Mail, MessageSquare, Trash2, Loader2 } from "lucide-react"
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon"
import { CommunicationLog } from "@/types"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"
import { useRouter } from "next/navigation"
import { format } from "date-fns"

interface PatientCommunicationLogProps {
    patientId: string
    logs: CommunicationLog[]
}

const typeIcons: Record<string, React.ComponentType<{ className?: string }>> = {
    call: Phone,
    whatsapp: WhatsAppIcon,
    email: Mail,
    sms: MessageSquare,
}

const typeColors: Record<string, string> = {
    call: "bg-blue-500/10 text-blue-500",
    whatsapp: "bg-green-500/10 text-green-500",
    email: "bg-purple-500/10 text-purple-500",
    sms: "bg-orange-500/10 text-orange-500",
}

export function PatientCommunicationLog({ patientId, logs: initialLogs }: PatientCommunicationLogProps) {
    const router = useRouter()
    const supabase = createClient()
    const [logs, setLogs] = useState(initialLogs)
    const [open, setOpen] = useState(false)
    const [loading, setLoading] = useState(false)

    const [newLog, setNewLog] = useState({
        type: "call",
        note: "",
    })

    async function handleSubmit() {
        if (!newLog.note.trim()) {
            toast.error("Please add a note")
            return
        }

        setLoading(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error("Not authenticated")

            const { data, error } = await supabase
                .from('communication_logs')
                .insert({
                    patient_id: patientId,
                    doctor_id: user.id,
                    type: newLog.type,
                    note: newLog.note,
                    log_date: new Date().toISOString(),
                })
                .select()
                .single()

            if (error) {
                toast.error(error.message)
                return
            }

            toast.success("Communication logged")
            setLogs([data, ...logs])
            setNewLog({ type: "call", note: "" })
            setOpen(false)
            router.refresh()
        } catch (error) {
            toast.error("Failed to log communication")
            console.error(error)
        } finally {
            setLoading(false)
        }
    }

    async function handleDelete(id: string) {
        try {
            const { error } = await supabase
                .from('communication_logs')
                .delete()
                .eq('id', id)

            if (error) {
                toast.error("Failed to delete log")
                return
            }

            toast.success("Log deleted")
            setLogs(logs.filter(l => l.id !== id))
            router.refresh()
        } catch (_error) {
            toast.error("An error occurred")
        }
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                    {logs.length} communication{logs.length !== 1 ? 's' : ''} logged
                </p>
                <Dialog open={open} onOpenChange={setOpen}>
                    <DialogTrigger asChild>
                        <Button size="sm">
                            <Plus className="mr-2 h-4 w-4" /> Log Communication
                        </Button>
                    </DialogTrigger>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Log Communication</DialogTitle>
                            <DialogDescription>Record a call, WhatsApp message, email, or SMS.</DialogDescription>
                        </DialogHeader>
                        <div className="space-y-4 pt-2">
                            <div className="space-y-2">
                                <Label>Type</Label>
                                <Select value={newLog.type} onValueChange={(val) => setNewLog({ ...newLog, type: val })}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="call">📞 Phone Call</SelectItem>
                                        <SelectItem value="whatsapp">💬 WhatsApp</SelectItem>
                                        <SelectItem value="email">📧 Email</SelectItem>
                                        <SelectItem value="sms">📱 SMS</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
                                <Label>Notes</Label>
                                <Textarea
                                    placeholder="What was discussed? Any follow-up needed?"
                                    className="resize-none h-24"
                                    value={newLog.note}
                                    onChange={(e) => setNewLog({ ...newLog, note: e.target.value })}
                                />
                            </div>
                            <Button onClick={handleSubmit} disabled={loading} className="w-full">
                                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Save Log
                            </Button>
                        </div>
                    </DialogContent>
                </Dialog>
            </div>

            {logs.length === 0 ? (
                <p className="text-center text-muted-foreground text-sm py-8">No communications logged yet.</p>
            ) : (
                <div className="space-y-3">
                    {logs.map((log) => {
                        const IconComponent = typeIcons[log.type || 'call'] || Phone
                        const colorClass = typeColors[log.type || 'call'] || typeColors.call
                        return (
                            <div key={log.id} className="flex items-start gap-3 p-3 rounded-lg border hover:bg-muted/50 transition-colors">
                                <div className={`flex items-center justify-center w-9 h-9 rounded-full shrink-0 ${colorClass}`}>
                                    <IconComponent className="h-4 w-4" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-1">
                                        <Badge variant="outline" className="text-xs capitalize">{log.type}</Badge>
                                        <span className="text-xs text-muted-foreground">
                                            {log.log_date ? format(new Date(log.log_date), "dd MMM yyyy, hh:mm a") : ''}
                                        </span>
                                    </div>
                                    <p className="text-sm">{log.note}</p>
                                </div>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive">
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Delete this log?</AlertDialogTitle>
                                            <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDelete(log.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                                Delete
                                            </AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
