'use client'

import { useState, useEffect } from "react"
import { Check, ChevronsUpDown, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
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
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"

interface PatientOption {
    id: string
    full_name: string
    patient_code?: string | null
    phone?: string | null
}

interface PatientComboboxProps {
    value: string
    onChange: (patientId: string) => void
    placeholder?: string
    disabled?: boolean
}

export function PatientCombobox({
    value,
    onChange,
    placeholder = "Select patient...",
    disabled = false,
}: PatientComboboxProps) {
    const [open, setOpen] = useState(false)
    const [search, setSearch] = useState("")
    const [patients, setPatients] = useState<PatientOption[]>([])
    const [fetchedPatient, setFetchedPatient] = useState<PatientOption | null>(null)
    const [loading, setLoading] = useState(false)

    const matchedInList = value ? patients.find(p => p.id === value) : undefined
    const selectedPatient = value
        ? (matchedInList ?? (fetchedPatient?.id === value ? fetchedPatient : null))
        : null

    // Fetch selected patient label only when not already loaded in search results
    useEffect(() => {
        if (!value || matchedInList || fetchedPatient?.id === value) return
        let cancelled = false
        const supabase = createClient()
        supabase
            .from('patients')
            .select('id, full_name, patient_code, phone')
            .eq('id', value)
            .maybeSingle()
            .then(({ data }) => {
                if (!cancelled && data) {
                    setFetchedPatient(data)
                }
            })
        return () => { cancelled = true }
    }, [value, matchedInList, fetchedPatient?.id])

    // Debounced server-side search (no 100-row cap)
    useEffect(() => {
        if (!open) return
        let cancelled = false
        const timer = setTimeout(async () => {
            setLoading(true)
            const supabase = createClient()
            const safeQ = search.trim().replace(/[,%()]/g, '')
            let query = supabase
                .from('patients')
                .select('id, full_name, patient_code, phone')
                .order('full_name', { ascending: true })
                .limit(20)

            if (safeQ) {
                query = query.or(`full_name.ilike.%${safeQ}%,patient_code.ilike.%${safeQ}%,phone.ilike.%${safeQ}%`)
            }

            const { data, error } = await query
            if (!cancelled) {
                if (!error && data) {
                    setPatients(data)
                }
                setLoading(false)
            }
        }, 200)

        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [open, search])

    const displayLabel = selectedPatient
        ? `${selectedPatient.full_name}${selectedPatient.patient_code ? ` (${selectedPatient.patient_code})` : ''}`
        : placeholder

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    disabled={disabled}
                    className={cn(
                        "w-full justify-between font-normal",
                        !value && "text-muted-foreground"
                    )}
                >
                    <span className="truncate">{displayLabel}</span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[260px] p-0" align="start">
                <Command shouldFilter={false}>
                    <CommandInput
                        placeholder="Search by name, code, or phone..."
                        value={search}
                        onValueChange={setSearch}
                    />
                    <CommandList>
                        {loading ? (
                            <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                                Searching...
                            </div>
                        ) : (
                            <>
                                <CommandEmpty>No patient found.</CommandEmpty>
                                <CommandGroup>
                                    {patients.map((patient) => (
                                        <CommandItem
                                            key={patient.id}
                                            value={patient.id}
                                            onSelect={() => {
                                                setFetchedPatient(patient)
                                                onChange(patient.id)
                                                setOpen(false)
                                            }}
                                        >
                                            <Check
                                                className={cn(
                                                    "mr-2 h-4 w-4",
                                                    patient.id === value ? "opacity-100" : "opacity-0"
                                                )}
                                            />
                                            <div className="flex-1 min-w-0">
                                                <div className="truncate">{patient.full_name}</div>
                                                {(patient.patient_code || patient.phone) && (
                                                    <div className="text-[11px] text-muted-foreground truncate">
                                                        {[patient.patient_code, patient.phone].filter(Boolean).join(' · ')}
                                                    </div>
                                                )}
                                            </div>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            </>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    )
}
