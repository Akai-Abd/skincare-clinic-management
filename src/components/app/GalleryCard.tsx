'use client'

import { useState, useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Calendar, User, Trash2, Loader2 } from "lucide-react"
import { deleteTreatmentPhoto } from "@/app/(dashboard)/results/actions"
import { toast } from "sonner"

interface GalleryItem {
    id: string
    treatment_name: string
    treatment_type?: string
    treatment_date: string
    before_photos?: string[]
    after_photos?: string[]
    patients?: { full_name: string }
}

interface GalleryCardProps {
    item: GalleryItem
}

export function GalleryCard({ item }: GalleryCardProps) {
    const [isPending, startTransition] = useTransition()
    const [deletingUrl, setDeletingUrl] = useState<string | null>(null)

    const handleDelete = (photoUrl: string, type: 'before' | 'after') => {
        if (confirm("Are you sure you want to delete this photo?")) {
            setDeletingUrl(photoUrl)
            startTransition(async () => {
                const result = await deleteTreatmentPhoto(item.id, photoUrl, type)
                if (result.success) {
                    toast.success("Photo deleted successfully")
                } else {
                    toast.error("Failed to delete photo")
                }
                setDeletingUrl(null)
            })
        }
    }

    return (
        <Card className="overflow-hidden">
            <CardHeader className="pb-3">
                <div className="flex justify-between items-start">
                    <div>
                        <CardTitle className="text-lg">{item.treatment_name}</CardTitle>
                        <CardDescription className="flex items-center mt-1">
                            <User className="mr-1 h-3 w-3" /> {item.patients?.full_name}
                        </CardDescription>
                    </div>
                    <Badge variant="outline">{item.treatment_type}</Badge>
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">Before</span>
                        <div className="aspect-square bg-muted rounded-md overflow-hidden relative group">
                            {item.before_photos?.[0] ? (
                                <>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={item.before_photos![0]}
                                        alt="Before"
                                        className="object-cover w-full h-full hover:scale-105 transition-transform"
                                    />
                                    <div className="absolute top-2 right-2">
                                        <Button
                                            variant="destructive"
                                            size="icon-xs"
                                            className="h-6 w-6"
                                            onClick={() => handleDelete(item.before_photos![0], 'before')}
                                            disabled={isPending && deletingUrl === item.before_photos![0]}
                                        >
                                            {isPending && deletingUrl === item.before_photos![0] ? (
                                                <Loader2 className="h-3 w-3 animate-spin" />
                                            ) : (
                                                <Trash2 className="h-3 w-3" />
                                            )}
                                        </Button>
                                    </div>
                                </>
                            ) : (
                                <div className="flex items-center justify-center h-full text-xs text-muted-foreground">No Photo</div>
                            )}
                        </div>
                    </div>
                    <div className="space-y-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">After</span>
                        <div className="aspect-square bg-muted rounded-md overflow-hidden relative group">
                            {item.after_photos?.[0] ? (
                                <>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={item.after_photos![0]}
                                        alt="After"
                                        className="object-cover w-full h-full hover:scale-105 transition-transform"
                                    />
                                    <div className="absolute top-2 right-2">
                                        <Button
                                            variant="destructive"
                                            size="icon-xs"
                                            className="h-6 w-6"
                                            onClick={() => handleDelete(item.after_photos![0], 'after')}
                                            disabled={isPending && deletingUrl === item.after_photos![0]}
                                        >
                                            {isPending && deletingUrl === item.after_photos![0] ? (
                                                <Loader2 className="h-3 w-3 animate-spin" />
                                            ) : (
                                                <Trash2 className="h-3 w-3" />
                                            )}
                                        </Button>
                                    </div>
                                </>
                            ) : (
                                <div className="flex items-center justify-center h-full text-xs text-muted-foreground">No Photo</div>
                            )}
                        </div>
                    </div>
                </div>
                <div className="flex items-center text-xs text-muted-foreground">
                    <Calendar className="mr-1 h-3 w-3" />
                    {new Date(item.treatment_date).toLocaleDateString()}
                </div>
            </CardContent>
        </Card>
    )
}
