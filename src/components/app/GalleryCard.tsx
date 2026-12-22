'use client'

import { useState, useTransition } from "react"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { Calendar, User, Trash2, Loader2 } from "lucide-react"
import { format, parseISO } from "date-fns"
import { deleteTreatmentPhoto } from "@/app/(dashboard)/results/actions"
import { toast } from "sonner"

interface GalleryItem {
    id: string
    treatment_name: string
    treatment_type?: string
    skin_concern?: string
    treatment_date: string
    before_photos?: string[]
    after_photos?: string[]
    before_signed_urls?: string[]
    after_signed_urls?: string[]
    patients?: { full_name: string }
}

interface GalleryCardProps {
    item: GalleryItem
}

export function GalleryCard({ item }: GalleryCardProps) {
    const [isPending, startTransition] = useTransition()
    const [deletingUrl, setDeletingUrl] = useState<string | null>(null)

    const handleDelete = (photoUrl: string, type: 'before' | 'after') => {
        setDeletingUrl(photoUrl)
        startTransition(async () => {
            const result = await deleteTreatmentPhoto(item.id, photoUrl, type)
            if (result.success) {
                toast.success("Photo deleted successfully")
            } else {
                toast.error(result.error || "Failed to delete photo")
            }
            setDeletingUrl(null)
        })
    }

    function renderPhotoSlot(label: string, type: 'before' | 'after', photos: string[] = [], signedUrls: string[] = []) {
        const primary = photos[0]
        const displayUrl = signedUrls[0] || ''
        return (
            <div className="space-y-1">
                <span className="text-xs font-semibold text-muted-foreground uppercase">{label}</span>
                <div className="aspect-square bg-muted rounded-md overflow-hidden relative group">
                    {primary ? (
                        <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {displayUrl ? (
                                <img
                                    src={displayUrl}
                                    alt={`${label} photo`}
                                    className="object-cover w-full h-full hover:scale-105 transition-transform"
                                />
                            ) : (
                                <div className="flex items-center justify-center w-full h-full text-xs text-muted-foreground">Unavailable</div>
                            )}
                            {photos.length > 1 && (
                                <Link
                                    href={`/treatments/${item.id}`}
                                    className="absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-black/85"
                                >
                                    +{photos.length - 1} more
                                </Link>
                            )}
                            <AlertDialog>
                                <AlertDialogTrigger asChild>
                                    <Button
                                        variant="destructive"
                                        size="icon-xs"
                                        className="h-6 w-6 absolute top-2 right-2"
                                        disabled={isPending && deletingUrl === primary}
                                        aria-label={`Delete ${type} photo`}
                                    >
                                        {isPending && deletingUrl === primary ? (
                                            <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                            <Trash2 className="h-3 w-3" />
                                        )}
                                    </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>Delete this photo?</AlertDialogTitle>
                                        <AlertDialogDescription>
                                            This will permanently remove the {type} photo from this treatment.
                                        </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                        <AlertDialogAction
                                            onClick={() => handleDelete(primary, type)}
                                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                        >
                                            Delete
                                        </AlertDialogAction>
                                    </AlertDialogFooter>
                                </AlertDialogContent>
                            </AlertDialog>
                        </>
                    ) : (
                        <Link
                            href={`/treatments/${item.id}`}
                            className="flex items-center justify-center h-full text-xs text-muted-foreground hover:text-foreground transition-colors"
                        >
                            + Add Photo
                        </Link>
                    )}
                </div>
            </div>
        )
    }

    return (
        <Card className="overflow-hidden">
            <CardHeader className="pb-3">
                <div className="flex justify-between items-start gap-2">
                    <div>
                        <CardTitle className="text-lg">
                            <Link href={`/treatments/${item.id}`} className="hover:underline">
                                {item.treatment_name}
                            </Link>
                        </CardTitle>
                        <CardDescription className="flex items-center mt-1">
                            <User className="mr-1 h-3 w-3" /> {item.patients?.full_name}
                        </CardDescription>
                    </div>
                    {(item.treatment_type || item.skin_concern) && (
                        <Badge variant="outline">{item.treatment_type || item.skin_concern}</Badge>
                    )}
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                    {renderPhotoSlot('Before', 'before', item.before_photos, item.before_signed_urls)}
                    {renderPhotoSlot('After', 'after', item.after_photos, item.after_signed_urls)}
                </div>
                <div className="flex items-center text-xs text-muted-foreground">
                    <Calendar className="mr-1 h-3 w-3" />
                    {item.treatment_date ? format(parseISO(item.treatment_date), "dd MMM yyyy") : "--"}
                </div>
            </CardContent>
        </Card>
    )
}
