"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Printer, Search, Trash2, Loader2, Download } from "lucide-react"
import { format } from "date-fns"
import { InvoiceWithPatient } from "@/types"
import { exportToCSV } from "@/lib/export-csv"

interface InvoicesTableProps {
    invoices: InvoiceWithPatient[]
}

export function InvoicesTable({ invoices: initialInvoices }: InvoicesTableProps) {
    const [searchQuery, setSearchQuery] = useState("")
    const [invoices, setInvoices] = useState<InvoiceWithPatient[]>(initialInvoices)
    const [deletingId, setDeletingId] = useState<string | null>(null)
    const router = useRouter()
    const supabase = createClient()

    useEffect(() => {
        setInvoices(initialInvoices)
    }, [initialInvoices])

    const handleDelete = async (id: string) => {
        if (!window.confirm("Are you sure you want to delete this invoice? This action cannot be undone.")) return
        
        setDeletingId(id)
        try {
            const { error } = await supabase.from('invoices').delete().eq('id', id)
            if (error) throw error
            
            toast.success("Invoice deleted successfully")
            setInvoices(prev => prev.filter(inv => inv.id !== id))
            router.refresh()
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : "Unknown error"
            toast.error("Failed to delete invoice: " + msg)
        } finally {
            setDeletingId(null)
        }
    }

    const filteredInvoices = invoices.filter(invoice =>
        invoice.patient?.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        invoice.invoice_number?.toLowerCase().includes(searchQuery.toLowerCase())
    )

    function handleExportCSV() {
        if (filteredInvoices.length === 0) {
            toast.error("No invoices to export")
            return
        }
        const rows = filteredInvoices.map(inv => ({
            invoice_number: inv.invoice_number,
            patient_name: inv.patient?.full_name || "",
            invoice_date: inv.created_at ? format(new Date(inv.created_at), "yyyy-MM-dd") : "",
            total: inv.total,
            status: inv.status,
            payment_status: inv.payment_status || "",
            payment_method: inv.payment_method || "",
        }))
        exportToCSV(
            `invoices-${new Date().toISOString().slice(0, 10)}`,
            [
                { label: "Invoice Number", key: "invoice_number" },
                { label: "Patient Name", key: "patient_name" },
                { label: "Date", key: "invoice_date" },
                { label: "Total (₹)", key: "total" },
                { label: "Status", key: "status" },
                { label: "Payment Status", key: "payment_status" },
                { label: "Payment Method", key: "payment_method" },
            ],
            rows
        )
        toast.success(`Exported ${filteredInvoices.length} invoices to CSV`)
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        type="search"
                        placeholder="Search invoices..."
                        className="pl-9"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportCSV}
                    className="flex items-center gap-1.5"
                >
                    <Download className="h-4 w-4" />
                    Export CSV
                </Button>
            </div>

            <div className="border rounded-md">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Invoice #</TableHead>
                            <TableHead>Patient</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Amount</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {filteredInvoices.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={6} className="text-center text-muted-foreground h-24">
                                    No invoices found.
                                </TableCell>
                            </TableRow>
                        ) : (
                            filteredInvoices.map((invoice) => (
                                <TableRow key={invoice.id}>
                                    <TableCell className="font-medium">
                                        <Link href={`/billing/${invoice.id}/print`} className="hover:underline">
                                            {invoice.invoice_number}
                                        </Link>
                                    </TableCell>
                                    <TableCell>
                                        <Link href={`/billing/${invoice.id}/print`} className="hover:underline">
                                            {invoice.patient?.full_name || 'Unknown Patient'}
                                        </Link>
                                    </TableCell>
                                    <TableCell>{format(new Date(invoice.created_at), "dd MMM yyyy")}</TableCell>
                                    <TableCell>
                                        <Badge variant={
                                            invoice.status === 'paid' ? 'default' :
                                                invoice.status === 'pending' ? 'secondary' : 'outline'
                                        }>
                                            {invoice.status}
                                        </Badge>
                                    </TableCell>
                                    <TableCell>₹{invoice.total}</TableCell>
                                    <TableCell className="text-right flex justify-end gap-2">
                                        <Button variant="ghost" size="icon" asChild>
                                            <Link href={`/billing/${invoice.id}/print`}>
                                                <Printer className="h-4 w-4" />
                                            </Link>
                                        </Button>
                                        <Button 
                                            variant="ghost" 
                                            size="icon" 
                                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                            onClick={() => handleDelete(invoice.id)}
                                            disabled={deletingId === invoice.id}
                                        >
                                            {deletingId === invoice.id ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                            ) : (
                                                <Trash2 className="h-4 w-4" />
                                            )}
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
