"use client"

import { useState } from "react"
import Link from "next/link"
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
import { Search, Trash2, Edit, Download, AlertTriangle } from "lucide-react"
import { Medicine } from "@/types"
import { useRouter } from "next/navigation"
import { deleteMedicine } from "@/actions/medicines"
import { toast } from "sonner"
import { exportToCSV } from "@/lib/export-csv"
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

interface MedicinesTableProps {
    medicines: Medicine[]
}

export function MedicinesTable({ medicines: initialMedicines }: MedicinesTableProps) {
    const router = useRouter()
    const [medicines, setMedicines] = useState(initialMedicines)
    const [searchQuery, setSearchQuery] = useState("")

    async function handleDelete(id: string) {
        try {
            const res = await deleteMedicine(id)

            if (!res.success) {
                toast.error(res.error || "Failed to delete medicine")
                return
            }

            toast.success("Medicine deleted successfully")
            setMedicines(medicines.filter((m) => m.id !== id))
            router.refresh()
        } catch (error) {
            toast.error("An error occurred")
            console.error(error)
        }
    }

    const filteredMedicines = medicines.filter(med =>
        med.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        med.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        med.description?.toLowerCase().includes(searchQuery.toLowerCase())
    )

    function handleExportCSV() {
        if (filteredMedicines.length === 0) {
            toast.error("No medicines to export")
            return
        }
        exportToCSV(
            `medicines-${new Date().toISOString().slice(0, 10)}`,
            [
                { label: "Medicine Name", key: "name" },
                { label: "Category", key: "category" },
                { label: "Stock", key: "stock" },
                { label: "Unit Price (₹)", key: "unit_price" },
                { label: "Low Stock Alert", key: "min_stock_alert" },
                { label: "Description", key: "description" },
            ],
            filteredMedicines as unknown as Record<string, unknown>[]
        )
        toast.success(`Exported ${filteredMedicines.length} medicines to CSV`)
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="relative flex-1 sm:max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search medicines..."
                        className="pl-9"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportCSV}
                    className="flex items-center justify-center gap-1.5 w-full sm:w-auto"
                >
                    <Download className="h-4 w-4" />
                    Export CSV
                </Button>
            </div>

            {filteredMedicines.length === 0 ? (
                <div className="rounded-md border py-10 text-center text-sm text-muted-foreground">
                    No medicines found.
                </div>
            ) : (
                <>
                    <div className="space-y-3 md:hidden">
                        {filteredMedicines.map((med) => {
                            const isLow = (med.stock ?? 0) <= (med.min_stock_alert ?? 10)
                            return (
                                <div key={med.id} className="space-y-2.5 rounded-lg border border-border bg-card p-3.5 text-xs">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="break-words text-sm font-medium text-foreground">{med.name}</div>
                                            {med.description && (
                                                <div className="line-clamp-2 text-muted-foreground">{med.description}</div>
                                            )}
                                        </div>
                                        {isLow && (
                                            <Badge variant="destructive" className="shrink-0 flex items-center gap-0.5 px-1.5 py-0 text-[10px]">
                                                <AlertTriangle className="h-2.5 w-2.5" /> Low
                                            </Badge>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 tabular-nums">
                                        <div>
                                            <div className="text-[11px] text-muted-foreground">Category</div>
                                            <div className="truncate text-foreground">{med.category || "—"}</div>
                                        </div>
                                        <div>
                                            <div className="text-[11px] text-muted-foreground">Stock</div>
                                            <div className={isLow ? "font-semibold text-destructive" : "font-medium text-foreground"}>
                                                {med.stock}
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <div className="text-[11px] text-muted-foreground">Price</div>
                                            <div className="font-semibold text-foreground">₹{med.unit_price}</div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 pt-1">
                                        <Button variant="outline" size="sm" asChild className="flex-1">
                                            <Link href={`/medicines/${med.id}/edit`}>
                                                <Edit className="mr-1.5 h-3.5 w-3.5" />
                                                Edit
                                            </Link>
                                        </Button>
                                        <AlertDialog>
                                            <AlertDialogTrigger asChild>
                                                <Button
                                                    variant="outline"
                                                    size="icon"
                                                    aria-label={`Delete medicine ${med.name}`}
                                                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </AlertDialogTrigger>
                                            <AlertDialogContent>
                                                <AlertDialogHeader>
                                                    <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                                                    <AlertDialogDescription>
                                                        This action cannot be undone. This will permanently delete <strong>{med.name}</strong> from the inventory.
                                                    </AlertDialogDescription>
                                                </AlertDialogHeader>
                                                <AlertDialogFooter>
                                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                    <AlertDialogAction onClick={() => handleDelete(med.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                                        Delete
                                                    </AlertDialogAction>
                                                </AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                    <div className="hidden overflow-x-auto rounded-md border md:block">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Name</TableHead>
                                    <TableHead>Category</TableHead>
                                    <TableHead>Stock</TableHead>
                                    <TableHead>Unit Price</TableHead>
                                    <TableHead className="text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredMedicines.map((med) => (
                            <TableRow key={med.id}>
                                <TableCell className="font-medium">
                                    {med.name}
                                    <div className="text-xs text-muted-foreground truncate max-w-[200px]">{med.description}</div>
                                </TableCell>
                                <TableCell>{med.category}</TableCell>
                                <TableCell>
                                    <div className="flex items-center gap-1.5">
                                        <span className={(med.stock ?? 0) <= (med.min_stock_alert ?? 10) ? "text-destructive font-semibold" : ""}>
                                            {med.stock}
                                        </span>
                                        {(med.stock ?? 0) <= (med.min_stock_alert ?? 10) && (
                                            <Badge variant="destructive" className="text-[10px] px-1.5 py-0 flex items-center gap-0.5">
                                                <AlertTriangle className="h-2.5 w-2.5" /> Low
                                            </Badge>
                                        )}
                                    </div>
                                </TableCell>
                                <TableCell>₹{med.unit_price}</TableCell>
                                <TableCell className="text-right">
                                    <div className="flex justify-end items-center gap-2">
                                        <Button variant="ghost" size="icon" asChild className="h-8 w-8 text-muted-foreground hover:text-primary">
                                            <Link href={`/medicines/${med.id}/edit`}>
                                                <Edit className="h-4 w-4" />
                                            </Link>
                                        </Button>
                                        <AlertDialog>
                                            <AlertDialogTrigger asChild>
                                                <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive">
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </AlertDialogTrigger>
                                            <AlertDialogContent>
                                                <AlertDialogHeader>
                                                    <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                                                    <AlertDialogDescription>
                                                        This action cannot be undone. This will permanently delete <strong>{med.name}</strong> from the inventory.
                                                    </AlertDialogDescription>
                                                </AlertDialogHeader>
                                                <AlertDialogFooter>
                                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                    <AlertDialogAction onClick={() => handleDelete(med.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                                        Delete
                                                    </AlertDialogAction>
                                                </AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>
                                </div>
                            </TableCell>
                        </TableRow>
                    ))}
                            </TableBody>
                        </Table>
                    </div>
                </>
            )}
        </div>
    )
}
