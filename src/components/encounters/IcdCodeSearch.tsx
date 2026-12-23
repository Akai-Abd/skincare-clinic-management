'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { addCondition, searchCodeCatalog, type CodeCatalogItem } from '@/actions/clinical'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

interface IcdCodeSearchProps {
    patientId: string
    encounterId?: string
    specialtyKey?: string
    disabled?: boolean
    onAdded?: () => void
}

const DEBOUNCE_MS = 250

export function IcdCodeSearch({
    patientId,
    encounterId,
    specialtyKey,
    disabled = false,
    onAdded,
}: IcdCodeSearchProps) {
    const [query, setQuery] = useState('')
    const [filterBySpecialty, setFilterBySpecialty] = useState(false)
    const [results, setResults] = useState<CodeCatalogItem[]>([])
    const [searching, setSearching] = useState(false)
    const [addingId, setAddingId] = useState<string | null>(null)
    const [searchError, setSearchError] = useState<string | null>(null)
    const [addedItems, setAddedItems] = useState<CodeCatalogItem[]>([])
    const requestCounterRef = useRef<number>(0)

    const isDisabled = Boolean(disabled) || !patientId

    useEffect(() => {
        requestCounterRef.current += 1
        setQuery('')
        setResults([])
        setAddedItems([])
        setSearchError(null)
        setAddingId(null)
        setSearching(false)
    }, [patientId])

    useEffect(() => {
        let cancelled = false
        requestCounterRef.current += 1

        const trimmed = query.trim()
        if (isDisabled || trimmed.length === 0) {
            setResults([])
            setSearching(false)
            setSearchError(null)
            return () => {
                cancelled = true
            }
        }

        const timer = setTimeout(async () => {
            const requestId = ++requestCounterRef.current
            setSearching(true)
            setSearchError(null)

            try {
                const res = await searchCodeCatalog(
                    trimmed,
                    filterBySpecialty && specialtyKey ? specialtyKey : undefined
                )
                if (cancelled || requestId !== requestCounterRef.current) return
                if (res.success) {
                    setResults(res.items)
                } else {
                    setResults([])
                    setSearchError(res.error || 'Could not search ICD-10 catalog')
                }
            } catch {
                if (cancelled || requestId !== requestCounterRef.current) return
                setResults([])
                setSearchError('Could not search ICD-10 catalog')
            } finally {
                if (!cancelled && requestId === requestCounterRef.current) {
                    setSearching(false)
                }
            }
        }, DEBOUNCE_MS)

        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [query, filterBySpecialty, specialtyKey, isDisabled])

    async function handleSelect(item: CodeCatalogItem) {
        if (isDisabled || addingId !== null || addedItems.some(added => added.id === item.id)) return
        setAddingId(item.id)
        try {
            const res = await addCondition({
                patient_id: patientId,
                encounter_id: encounterId || null,
                code_system: 'ICD-10',
                code: item.code,
                label: item.label,
                clinical_status: 'active',
                is_chronic: false,
            })
            if (!res.success) {
                toast.error(res.error || 'Could not add diagnosis')
                return
            }
            setAddedItems(prev => (prev.some(existing => existing.id === item.id) ? prev : [...prev, item]))
            toast.success(`Added ${item.code} — ${item.label}`)
            onAdded?.()
        } catch {
            toast.error('Could not add diagnosis')
        } finally {
            setAddingId(null)
        }
    }

    return (
        <Card>
            <CardHeader className="pb-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                        <CardTitle className="text-base">ICD-10 Diagnosis Coding</CardTitle>
                        <CardDescription>
                            Search the standardized ICD-10 catalog to attach diagnoses to this patient&apos;s problem list.
                        </CardDescription>
                    </div>
                    {specialtyKey && (
                        <Button
                            type="button"
                            variant={filterBySpecialty ? 'default' : 'outline'}
                            size="sm"
                            disabled={isDisabled}
                            onClick={() => setFilterBySpecialty(prev => !prev)}
                        >
                            {filterBySpecialty ? 'Specialty Filter: On' : 'All Specialties'}
                        </Button>
                    )}
                </div>
            </CardHeader>
            <CardContent className="space-y-3">
                <div className="relative">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                        type="search"
                        aria-label="Search ICD-10 diagnosis codes"
                        className="pl-9 pr-9"
                        placeholder={
                            !patientId
                                ? 'Select a patient first to attach ICD-10 diagnoses...'
                                : 'Search by ICD-10 code or condition (e.g., I10, diabetes, asthma)...'
                        }
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        disabled={isDisabled}
                    />
                    {searching && (
                        <Loader2 className="w-4 h-4 text-muted-foreground animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                    )}
                </div>

                {!patientId && (
                    <p className="text-xs text-muted-foreground">
                        Select a patient above to search and attach ICD-10 diagnoses.
                    </p>
                )}

                {disabled && patientId && (
                    <p className="text-xs text-muted-foreground">
                        This encounter is locked; adding new ICD-10 diagnoses here is disabled.
                    </p>
                )}

                {searchError && (
                    <p className="text-xs text-destructive">{searchError}</p>
                )}

                {!isDisabled && query.trim().length > 0 && !searching && !searchError && results.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                        No matching ICD-10 codes found{filterBySpecialty ? ' for this specialty' : ''}.
                    </p>
                )}

                {results.length > 0 && (
                    <div className="divide-y rounded-md border max-h-60 overflow-y-auto">
                        {results.map(item => {
                            const isAdding = addingId === item.id
                            const alreadyAdded = addedItems.some(added => added.id === item.id)
                            return (
                                <div
                                    key={item.id}
                                    className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Badge variant="outline" className="font-mono text-xs shrink-0">
                                                {item.code}
                                            </Badge>
                                            <span className="font-medium truncate">{item.label}</span>
                                        </div>
                                    </div>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant={alreadyAdded ? 'secondary' : 'outline'}
                                        disabled={isDisabled || addingId !== null || alreadyAdded}
                                        onClick={() => handleSelect(item)}
                                    >
                                        {isAdding ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : alreadyAdded ? (
                                            <>
                                                <Check className="w-3.5 h-3.5 mr-1" />
                                                Added
                                            </>
                                        ) : (
                                            <>
                                                <Plus className="w-3.5 h-3.5 mr-1" />
                                                Add
                                            </>
                                        )}
                                    </Button>
                                </div>
                            )
                        })}
                    </div>
                )}

                {addedItems.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-xs text-muted-foreground mr-1">Attached in this session:</span>
                        {addedItems.map(item => (
                            <Badge key={item.id} variant="secondary" className="text-xs">
                                {item.code} — {item.label}
                            </Badge>
                        ))}
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
