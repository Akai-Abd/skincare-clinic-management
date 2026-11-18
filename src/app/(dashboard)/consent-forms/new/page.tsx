'use client'

import { useState, useEffect } from "react"
import { createClient } from "@/lib/supabase/client"
import { createConsentForm } from "@/actions/consent-forms"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import { toast } from "sonner"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, ShieldCheck, FileText, Camera, Syringe, Heart, ChevronsUpDown, Check, Calendar } from "lucide-react"
import Link from "next/link"
import { cn } from "@/lib/utils"

interface Patient {
    id: string
    full_name: string
    patient_code: string
}

interface Treatment {
    id: string
    treatment_name: string
}

const formTypes = [
    { value: "general", label: "General", icon: FileText, description: "Standard consent for procedures", color: "border-blue-500/30 hover:border-blue-500 hover:bg-blue-500/5" },
    { value: "treatment", label: "Treatment", icon: Syringe, description: "Specific treatment consent", color: "border-purple-500/30 hover:border-purple-500 hover:bg-purple-500/5" },
    { value: "photography", label: "Photography", icon: Camera, description: "Photo/video consent", color: "border-cyan-500/30 hover:border-cyan-500 hover:bg-cyan-500/5" },
    { value: "anesthesia", label: "Anesthesia", icon: Heart, description: "Anesthesia consent", color: "border-orange-500/30 hover:border-orange-500 hover:bg-orange-500/5" },
]

export default function NewConsentFormPage() {
    const router = useRouter()
    const searchParams = useSearchParams()
    const preselectedPatientId = searchParams.get('patient_id')

    const [patients, setPatients] = useState<Patient[]>([])
    const [treatments, setTreatments] = useState<Treatment[]>([])
    const [patientOpen, setPatientOpen] = useState(false)
    const [selectedPatient, setSelectedPatient] = useState("")
    const [selectedTreatment, setSelectedTreatment] = useState("")
    const [formType, setFormType] = useState("general")
    const [title, setTitle] = useState("")
    const [content, setContent] = useState("")
    const [expiresAt, setExpiresAt] = useState("")
    const [isSubmitting, setIsSubmitting] = useState(false)

    useEffect(() => {
        const supabase = createClient()
        supabase.from('patients').select('id, full_name, patient_code').order('full_name').limit(100).then(({ data }) => {
            setPatients(data || [])
            if (preselectedPatientId) {
                setSelectedPatient(preselectedPatientId)
            }
        })
    }, [preselectedPatientId])

    useEffect(() => {
        if (!selectedPatient) return
        const supabase = createClient()
        supabase.from('treatments').select('id, treatment_name').eq('patient_id', selectedPatient).order('treatment_date', { ascending: false }).limit(100).then(({ data }) => {
            setTreatments(data || [])
        })
    }, [selectedPatient])

    const handleSubmit = async () => {
        if (!selectedPatient || !title.trim() || !formType) {
            toast.error("Please fill in all required fields.")
            return
        }

        setIsSubmitting(true)
        const result = await createConsentForm({
            patient_id: selectedPatient,
            treatment_id: selectedTreatment || undefined,
            form_type: formType,
            title: title.trim(),
            content: content.trim(),
            expires_at: expiresAt || undefined,
        })
        setIsSubmitting(false)

        if (result.error) {
            toast.error(result.error)
        } else {
            toast.success("Consent form created!")
            router.push('/consent-forms')
        }
    }

    const selectedPatientName = patients.find(p => p.id === selectedPatient)?.full_name || ""

    return (
        <div className="space-y-6 max-w-3xl mx-auto">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href="/consent-forms"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-teal-400 to-blue-500 bg-clip-text text-transparent">
                        New Consent Form
                    </h1>
                    <p className="text-sm text-muted-foreground">Create a consent form for a patient</p>
                </div>
            </div>

            {/* Patient Selection */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-sm">Select Patient *</CardTitle>
                </CardHeader>
                <CardContent>
                    <Popover open={patientOpen} onOpenChange={setPatientOpen}>
                        <PopoverTrigger asChild>
                            <Button variant="outline" role="combobox" className="w-full justify-between">
                                {selectedPatientName || "Search for a patient..."}
                                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-full p-0" align="start">
                            <Command>
                                <CommandInput placeholder="Search patients..." />
                                <CommandList>
                                    <CommandEmpty>No patient found.</CommandEmpty>
                                    <CommandGroup>
                                        {patients.map((patient) => (
                                            <CommandItem
                                                key={patient.id}
                                                value={patient.full_name}
                                                onSelect={() => {
                                                    setSelectedPatient(patient.id)
                                                    setSelectedTreatment("")
                                                    setTreatments([])
                                                    setPatientOpen(false)
                                                }}
                                            >
                                                <Check className={cn("mr-2 h-4 w-4", selectedPatient === patient.id ? "opacity-100" : "opacity-0")} />
                                                <span>{patient.full_name}</span>
                                                <span className="ml-auto text-xs text-muted-foreground">{patient.patient_code}</span>
                                            </CommandItem>
                                        ))}
                                    </CommandGroup>
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>
                </CardContent>
            </Card>

            {/* Link to Treatment (optional) */}
            {selectedPatient && treatments.length > 0 && (
                <Card>
                    <CardHeader>
                        <CardTitle className="text-sm">Link to Treatment (Optional)</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <select
                            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                            value={selectedTreatment}
                            onChange={(e) => setSelectedTreatment(e.target.value)}
                        >
                            <option value="">None</option>
                            {treatments.map((t) => (
                                <option key={t.id} value={t.id}>{t.treatment_name}</option>
                            ))}
                        </select>
                    </CardContent>
                </Card>
            )}

            {/* Form Type */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-sm">Form Type *</CardTitle>
                    <CardDescription className="text-xs">Select the type of consent</CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="grid grid-cols-2 gap-3">
                        {formTypes.map((type) => {
                            const Icon = type.icon
                            const isSelected = formType === type.value
                            return (
                                <button
                                    key={type.value}
                                    onClick={() => setFormType(type.value)}
                                    className={cn(
                                        "flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all text-center",
                                        type.color,
                                        isSelected && "ring-2 ring-teal-500 border-teal-500 bg-teal-500/10"
                                    )}
                                >
                                    <Icon className={cn("h-6 w-6", isSelected ? "text-teal-400" : "text-muted-foreground")} />
                                    <span className="text-sm font-medium">{type.label}</span>
                                    <span className="text-[10px] text-muted-foreground">{type.description}</span>
                                </button>
                            )
                        })}
                    </div>
                </CardContent>
            </Card>

            {/* Title & Content */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-sm">Form Details *</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div>
                        <Label className="text-xs text-muted-foreground">Title</Label>
                        <Input placeholder="e.g. Consent for Laser Treatment" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1" />
                    </div>
                    <div>
                        <Label className="text-xs text-muted-foreground">Content</Label>
                        <Textarea
                            placeholder="Enter the consent form content here. You can use markdown formatting."
                            value={content}
                            onChange={(e) => setContent(e.target.value)}
                            className="mt-1 min-h-[200px] font-mono text-sm"
                        />
                    </div>
                    <div>
                        <Label className="text-xs text-muted-foreground">Expiry Date (Optional)</Label>
                        <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="mt-1 w-fit" />
                    </div>
                </CardContent>
            </Card>

            {/* Submit */}
            <div className="flex justify-end gap-3">
                <Button variant="outline" asChild>
                    <Link href="/consent-forms">Cancel</Link>
                </Button>
                <Button
                    className="bg-gradient-to-r from-teal-600 to-blue-600 hover:from-teal-500 hover:to-blue-500"
                    onClick={handleSubmit}
                    disabled={isSubmitting || !selectedPatient || !title.trim()}
                >
                    <ShieldCheck className="h-4 w-4 mr-2" />
                    {isSubmitting ? "Creating..." : "Create Consent Form"}
                </Button>
            </div>
        </div>
    )
}
