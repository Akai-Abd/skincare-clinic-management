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
import { Search, Trash2, Edit } from "lucide-react"
import { TreatmentCatalogItem } from "@/types"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"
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

interface TreatmentCatalogTableProps {
    items: TreatmentCatalogItem[]
}

export function TreatmentCatalogTable({ items: initialItems }: TreatmentCatalogTableProps) {
    const router = useRouter()
    const supabase = createClient()
    const [items, setItems] = useState(initialItems)
    const [searchQuery, setSearchQuery] = useState("")

    async function handleDelete(id: string) {
        try {
            const { error } = await supabase
                .from("treatment_catalog")
                .delete()
                .eq("id", id)

            if (error) {
                toast.error("Failed to delete catalog item")
                console.error(error)
                return
            }

            toast.success("Treatment removed from catalog")
            setItems(items.filter((item) => item.id !== id))
            router.refresh()
        } catch (error) {
            toast.error("An error occurred")
            console.error(error)
        }
    }

    const filteredItems = items.filter(item =>
        item.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description?.toLowerCase().includes(searchQuery.toLowerCase())
    )

    const formatCurrency = (amount: number | undefined) => {
        if (!amount) return '—'
        return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount)
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center relative max-w-sm">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                    placeholder="Search treatments..."
                    className="pl-9"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                />
            </div>

            <div className="rounded-md border">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Treatment Name</TableHead>
                            <TableHead>Category</TableHead>
                            <TableHead>Default Cost</TableHead>
                            <TableHead>Duration</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {filteredItems.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={5} className="h-24 text-center">
                                    No treatments in catalog. Add one to get started.
                                </TableCell>
                            </TableRow>
                        ) : (filteredItems.map((item) => (
                            <TableRow key={item.id}>
                                <TableCell className="font-medium">
                                    {item.name}
                                    {item.description && (
                                        <div className="text-xs text-muted-foreground truncate max-w-[250px]">{item.description}</div>
                                    )}
                                </TableCell>
                                <TableCell>
                                    {item.category && <Badge variant="secondary">{item.category}</Badge>}
                                </TableCell>
                                <TableCell>{formatCurrency(item.default_cost)}</TableCell>
                                <TableCell>
                                    {item.duration_minutes ? `${item.duration_minutes} min` : '—'}
                                </TableCell>
                                <TableCell className="text-right">
                                    <div className="flex justify-end items-center gap-2">
                                        <Button variant="ghost" size="icon" asChild className="h-8 w-8 text-muted-foreground hover:text-primary">
                                            <Link href={`/treatment-catalog/${item.id}`}>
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
                                                        This action cannot be undone. This will permanently remove <strong>{item.name}</strong> from the catalog.
                                                    </AlertDialogDescription>
                                                </AlertDialogHeader>
                                                <AlertDialogFooter>
                                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                    <AlertDialogAction onClick={() => handleDelete(item.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                                        Delete
                                                    </AlertDialogAction>
                                                </AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>
                                    </div>
                                </TableCell>
                            </TableRow>
                        )))}
                    </TableBody>
                </Table>
            </div>
        </div>
    )
}
