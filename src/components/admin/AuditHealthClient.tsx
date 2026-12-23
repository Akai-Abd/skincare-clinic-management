'use client'

import { useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, Search } from 'lucide-react'
import type { AdminAuditAndHealthData } from '@/actions/saas-admin'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'

interface AuditHealthClientProps {
    initialData: AdminAuditAndHealthData
    initialError?: string | null
}

function formatDateTime(iso: string): string {
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
    }).format(new Date(iso))
}

export function AuditHealthClient({ initialData, initialError }: AuditHealthClientProps) {
    const [search, setSearch] = useState('')

    const filteredLogs = useMemo(() => {
        const needle = search.trim().toLowerCase()
        if (!needle) return initialData.auditLogs
        return initialData.auditLogs.filter(
            (entry) =>
                entry.action.toLowerCase().includes(needle) ||
                entry.resourceType.toLowerCase().includes(needle) ||
                (entry.clinicName?.toLowerCase().includes(needle) ?? false) ||
                (entry.actorEmail?.toLowerCase().includes(needle) ?? false) ||
                entry.metadataSummary.toLowerCase().includes(needle),
        )
    }, [initialData.auditLogs, search])

    const missingRequired = initialData.envReadiness.filter((i) => i.required && !i.configured)

    return (
        <div className="space-y-6">
            {initialError && (
                <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200">
                    {initialError}
                </div>
            )}

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Deployment Environment Readiness</CardTitle>
                    <CardDescription>
                        Boolean presence checks only — secret values are never read into the browser.{' '}
                        {missingRequired.length === 0
                            ? 'All required keys are configured.'
                            : `${missingRequired.length} required key(s) missing.`}
                    </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {initialData.envReadiness.map((item) => (
                        <div
                            key={item.key}
                            className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3"
                        >
                            <div className="min-w-0">
                                <div className="text-sm font-medium text-foreground">{item.label}</div>
                                <div className="truncate font-mono text-[11px] text-muted-foreground">{item.key}</div>
                                <div className="mt-1 text-[11px] uppercase tracking-wide text-muted-foreground/80">
                                    {item.category} · {item.required ? 'Required' : 'Optional'}
                                </div>
                            </div>
                            {item.configured ? (
                                <Badge variant="outline" className="shrink-0 border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                                    <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                                    Set
                                </Badge>
                            ) : (
                                <Badge
                                    variant="outline"
                                    className={
                                        item.required
                                            ? 'shrink-0 border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300'
                                            : 'shrink-0 border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                                    }
                                >
                                    <AlertCircle className="mr-1 h-3 w-3" aria-hidden="true" />
                                    Missing
                                </Badge>
                            )}
                        </div>
                    ))}
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="text-base">Immutable Audit Log ({filteredLogs.length})</CardTitle>
                        <CardDescription>Recent platform &amp; clinic events (secrets and raw UTRs omitted).</CardDescription>
                    </div>
                    <div className="relative w-full sm:w-72">
                        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Filter action, resource, clinic..."
                            className="pl-9"
                        />
                    </div>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    {filteredLogs.length === 0 ? (
                        <p className="py-10 text-center text-sm text-muted-foreground">
                            No audit entries match the current filter.
                        </p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Time (IST)</TableHead>
                                    <TableHead>Action</TableHead>
                                    <TableHead>Scope / Actor</TableHead>
                                    <TableHead>Summary</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredLogs.map((entry) => (
                                    <TableRow key={entry.id}>
                                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                            {formatDateTime(entry.createdAt)}
                                        </TableCell>
                                        <TableCell>
                                            <div className="text-sm font-medium text-foreground">{entry.action}</div>
                                            <div className="font-mono text-xs text-muted-foreground">{entry.resourceType}</div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="text-sm text-foreground">{entry.clinicName ?? 'Platform'}</div>
                                            <div className="text-xs text-muted-foreground">{entry.actorEmail ?? 'System'}</div>
                                        </TableCell>
                                        <TableCell className="font-mono text-xs text-muted-foreground">
                                            {entry.metadataSummary}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
