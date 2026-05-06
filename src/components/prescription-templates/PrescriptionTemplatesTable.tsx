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
import { PrescriptionTemplate } from "@/types"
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

interface PrescriptionTemplatesTableProps {
    templates: PrescriptionTemplate[]
}

export function PrescriptionTemplatesTable({ templates: initialTemplates }: PrescriptionTemplatesTableProps) {
    const router = useRouter()
    const supabase = createClient()
    const [templates, setTemplates] = useState(initialTemplates)
    const [searchQuery, setSearchQuery] = useState("")

    async function handleDelete(id: string) {
        try {
            const { error } = await supabase
                .from("prescription_templates")
                .delete()
                .eq("id", id)

            if (error) {
                toast.error("Failed to delete template")
                console.error(error)
                return
            }

            toast.success("Template deleted successfully")
            setTemplates(templates.filter((t) => t.id !== id))
            router.refresh()
        } catch (error) {
            toast.error("An error occurred")
            console.error(error)
        }
    }

    const filteredTemplates = templates.filter(t =>
        t.template_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.skin_concern?.toLowerCase().includes(searchQuery.toLowerCase())
    )

    return (
        <div className="space-y-4">
            <div className="flex items-center relative max-w-sm">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                    placeholder="Search templates..."
                    className="pl-9"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                />
            </div>

            <div className="rounded-md border">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Template Name</TableHead>
                            <TableHead>Skin Concern</TableHead>
                            <TableHead>Medicines</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {filteredTemplates.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={4} className="h-24 text-center">
                                    No templates found. Create one to get started.
                                </TableCell>
                            </TableRow>
                        ) : (filteredTemplates.map((template) => {
                            const medicines = Array.isArray(template.medicines) ? template.medicines : []
                            return (
                                <TableRow key={template.id}>
                                    <TableCell className="font-medium">
                                        {template.template_name}
                                    </TableCell>
                                    <TableCell>
                                        {template.skin_concern && (
                                            <Badge variant="secondary">{template.skin_concern}</Badge>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <span className="text-muted-foreground text-sm">
                                            {medicines.length} medicine{medicines.length !== 1 ? 's' : ''}
                                        </span>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex justify-end items-center gap-2">
                                            <Button variant="ghost" size="icon" asChild className="h-8 w-8 text-muted-foreground hover:text-primary">
                                                <Link href={`/prescription-templates/${template.id}`}>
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
                                                            This action cannot be undone. This will permanently delete the template <strong>{template.template_name}</strong>.
                                                        </AlertDialogDescription>
                                                    </AlertDialogHeader>
                                                    <AlertDialogFooter>
                                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                        <AlertDialogAction onClick={() => handleDelete(template.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                                            Delete
                                                        </AlertDialogAction>
                                                    </AlertDialogFooter>
                                                </AlertDialogContent>
                                            </AlertDialog>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            )
                        }))}
                    </TableBody>
                </Table>
            </div>
        </div>
    )
}
