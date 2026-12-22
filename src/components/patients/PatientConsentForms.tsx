'use client'

import { ConsentForm } from "@/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FileText, Plus, Eye } from "lucide-react"
import Link from "next/link"
import { format } from "date-fns"

interface PatientConsentFormsProps {
    consentForms: ConsentForm[]
    patientId: string
}

const statusColors: Record<string, string> = {
    pending: "bg-amber-500/15 text-amber-500 border-amber-500/20",
    signed: "bg-emerald-500/15 text-emerald-500 border-emerald-500/20",
    declined: "bg-red-500/15 text-red-500 border-red-500/20",
    expired: "bg-gray-500/15 text-gray-400 border-gray-500/20",
}

export function PatientConsentForms({ consentForms, patientId }: PatientConsentFormsProps) {
    if (consentForms.length === 0) {
        return (
            <div className="text-center py-8 space-y-3">
                <FileText className="h-10 w-10 mx-auto text-muted-foreground/50" />
                <p className="text-muted-foreground text-sm">No consent forms for this patient.</p>
                <Button asChild size="sm">
                    <Link href={`/consent-forms/new?patient_id=${patientId}`}>
                        <Plus className="h-4 w-4 mr-1" />
                        Create Consent Form
                    </Link>
                </Button>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <div className="flex justify-end">
                <Button asChild size="sm">
                    <Link href={`/consent-forms/new?patient_id=${patientId}`}>
                        <Plus className="h-4 w-4 mr-1" />
                        Create Consent
                    </Link>
                </Button>
            </div>
            <div className="space-y-3">
                {consentForms.map((form) => (
                    <div key={form.id} className="flex items-center justify-between gap-2 p-3 rounded-lg border hover:bg-muted/50 transition-colors group">
                        <div className="flex items-center gap-3 min-w-0">
                            <FileText className="h-5 w-5 text-teal-400 shrink-0" />
                            <div className="min-w-0">
                                <p className="text-sm font-medium truncate">{form.title}</p>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                    <span className="capitalize">{form.form_type}</span>
                                    <span>•</span>
                                    <span>{form.created_at ? format(new Date(form.created_at), "dd MMM yyyy") : "—"}</span>
                                </div>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                            <Badge variant="outline" className={`capitalize text-xs ${statusColors[form.status] || ""}`}>
                                {form.status}
                            </Badge>
                            <Button variant="ghost" size="sm" asChild className="sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                                <Link href={`/consent-forms/${form.id}`}>
                                    <Eye className="h-4 w-4" />
                                </Link>
                            </Button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}
