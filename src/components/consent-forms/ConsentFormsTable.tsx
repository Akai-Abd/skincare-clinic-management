'use client'

import { useState } from "react"
import { ConsentForm } from "@/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import { Search, Plus, Eye, FileText } from "lucide-react"
import Link from "next/link"
import { format } from "date-fns"

interface ConsentFormsTableProps {
    forms: ConsentForm[]
}

const statusColors: Record<string, string> = {
    pending: "bg-amber-500/15 text-amber-500 border-amber-500/20",
    signed: "bg-emerald-500/15 text-emerald-500 border-emerald-500/20",
    declined: "bg-red-500/15 text-red-500 border-red-500/20",
    expired: "bg-gray-500/15 text-gray-400 border-gray-500/20",
}

const formTypeColors: Record<string, string> = {
    general: "bg-blue-500/15 text-blue-400 border-blue-500/20",
    treatment: "bg-purple-500/15 text-purple-400 border-purple-500/20",
    photography: "bg-cyan-500/15 text-cyan-400 border-cyan-500/20",
    anesthesia: "bg-orange-500/15 text-orange-400 border-orange-500/20",
}

export function ConsentFormsTable({ forms }: ConsentFormsTableProps) {
    const [search, setSearch] = useState("")
    const [statusFilter, setStatusFilter] = useState("all")
    const [typeFilter, setTypeFilter] = useState("all")

    const filtered = forms.filter(form => {
        const matchSearch = search === "" ||
            form.title.toLowerCase().includes(search.toLowerCase()) ||
            form.patients?.full_name?.toLowerCase().includes(search.toLowerCase())
        const matchStatus = statusFilter === "all" || form.status === statusFilter
        const matchType = typeFilter === "all" || form.form_type === typeFilter
        return matchSearch && matchStatus && matchType
    })

    return (
        <div className="space-y-4">
            {/* Filters */}
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
                <div className="relative flex-1 w-full">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search by title or patient name..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-9"
                    />
                </div>
                <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                        <SelectTrigger className="w-full sm:w-[140px]">
                            <SelectValue placeholder="Status" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Status</SelectItem>
                            <SelectItem value="pending">Pending</SelectItem>
                            <SelectItem value="signed">Signed</SelectItem>
                            <SelectItem value="declined">Declined</SelectItem>
                            <SelectItem value="expired">Expired</SelectItem>
                        </SelectContent>
                    </Select>
                    <Select value={typeFilter} onValueChange={setTypeFilter}>
                        <SelectTrigger className="w-full sm:w-[160px]">
                            <SelectValue placeholder="Form Type" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Types</SelectItem>
                            <SelectItem value="general">General</SelectItem>
                            <SelectItem value="treatment">Treatment</SelectItem>
                            <SelectItem value="photography">Photography</SelectItem>
                            <SelectItem value="anesthesia">Anesthesia</SelectItem>
                        </SelectContent>
                    </Select>
                    <Button asChild className="w-full sm:w-auto">
                        <Link href="/consent-forms/new">
                            <Plus className="h-4 w-4 mr-2" />
                            New Consent Form
                        </Link>
                    </Button>
                </div>
            </div>

            {/* Table */}
            <div className="rounded-lg border bg-card overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Patient</TableHead>
                            <TableHead>Type</TableHead>
                            <TableHead>Title</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {filtered.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={6} className="text-center py-8">
                                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                                        <FileText className="h-8 w-8 opacity-50" />
                                        <p className="text-sm">No consent forms found.</p>
                                    </div>
                                </TableCell>
                            </TableRow>
                        ) : (
                            filtered.map((form) => (
                                <TableRow key={form.id} className="group hover:bg-muted/50 transition-colors">
                                    <TableCell>
                                        <div className="font-medium">{form.patients?.full_name || "—"}</div>
                                        <div className="text-xs text-muted-foreground">{form.patients?.patient_code}</div>
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant="outline" className={`capitalize ${formTypeColors[form.form_type] || ""}`}>
                                            {form.form_type}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="max-w-[200px] truncate">{form.title}</TableCell>
                                    <TableCell>
                                        <Badge variant="outline" className={`capitalize ${statusColors[form.status] || ""}`}>
                                            {form.status}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="text-sm text-muted-foreground">
                                        {form.created_at ? format(new Date(form.created_at), "dd MMM yyyy") : "—"}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={`/consent-forms/${form.id}`}>
                                                <Eye className="h-4 w-4 mr-1" />
                                                View
                                            </Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>
        </div>
    )
}
