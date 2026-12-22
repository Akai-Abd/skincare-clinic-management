'use client'

import { Button } from "@/components/ui/button"
import { ArrowLeft } from "lucide-react"
import Link from 'next/link'
import { PatientForm } from "@/components/patients/PatientForm"

export default function AddPatientPage() {
    return (
        <div className="space-y-6 max-w-2xl mx-auto">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href="/patients"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Add New Patient</h1>
                    <p className="text-muted-foreground">Enter patient details to create a new record.</p>
                </div>
            </div>

            <PatientForm />
        </div>
    )
}
