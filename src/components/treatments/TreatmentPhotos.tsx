'use client'

import { useState, useRef } from "react"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { addTreatmentPhotos } from "@/actions/treatments"
import { deleteTreatmentPhoto } from "@/app/(dashboard)/results/actions"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import { Camera, Loader2, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"

const MIME_TO_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
}
const MAX_FILE_SIZE = 5 * 1024 * 1024

interface TreatmentPhotosProps {
    treatmentId: string
    initialBeforePhotos: string[]
    initialAfterPhotos: string[]
}

export function TreatmentPhotos({
    treatmentId,
    initialBeforePhotos,
    initialAfterPhotos,
}: TreatmentPhotosProps) {
    const router = useRouter()
    const supabase = createClient()
    const [beforePhotos, setBeforePhotos] = useState<string[]>(initialBeforePhotos)
    const [afterPhotos, setAfterPhotos] = useState<string[]>(initialAfterPhotos)
    const [uploadingType, setUploadingType] = useState<'before' | 'after' | null>(null)
    const [deletingUrl, setDeletingUrl] = useState<string | null>(null)
    const beforeInputRef = useRef<HTMLInputElement>(null)
    const afterInputRef = useRef<HTMLInputElement>(null)

    async function handleUpload(type: 'before' | 'after', files: FileList | null) {
        if (!files || files.length === 0) return
        setUploadingType(type)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) {
                toast.error('Not authenticated')
                return
            }

            const uploadedUrls: string[] = []
            for (const file of Array.from(files)) {
                const ext = MIME_TO_EXT[file.type]
                if (!ext) {
                    toast.error(`Unsupported image type: ${file.name}`)
                    continue
                }
                if (file.size > MAX_FILE_SIZE) {
                    toast.error(`${file.name} exceeds 5MB limit`)
                    continue
                }

                const filePath = `${user.id}/${crypto.randomUUID()}.${ext}`
                const { error: uploadError } = await supabase.storage
                    .from('treatment-photos')
                    .upload(filePath, file, { contentType: file.type })

                if (uploadError) {
                    toast.error(`Failed to upload ${file.name}: ${uploadError.message}`)
                    continue
                }

                const { data: { publicUrl } } = supabase.storage
                    .from('treatment-photos')
                    .getPublicUrl(filePath)
                uploadedUrls.push(publicUrl)
            }

            if (uploadedUrls.length === 0) return

            const res = await addTreatmentPhotos(treatmentId, type, uploadedUrls)
            if (!res.success || !res.photos) {
                toast.error(res.error || 'Failed to save photos')
                return
            }

            if (type === 'before') setBeforePhotos(res.photos)
            else setAfterPhotos(res.photos)

            toast.success(`Added ${uploadedUrls.length} ${type} photo(s)`)
            router.refresh()
        } catch (err) {
            console.error('Upload error:', err)
            toast.error('Failed to upload photos')
        } finally {
            setUploadingType(null)
            if (type === 'before' && beforeInputRef.current) beforeInputRef.current.value = ''
            if (type === 'after' && afterInputRef.current) afterInputRef.current.value = ''
        }
    }

    async function handleDelete(photoUrl: string, type: 'before' | 'after') {
        setDeletingUrl(photoUrl)
        try {
            const res = await deleteTreatmentPhoto(treatmentId, photoUrl, type)
            if (!res.success) {
                toast.error(res.error || 'Failed to delete photo')
                return
            }
            if (type === 'before') setBeforePhotos(prev => prev.filter(u => u !== photoUrl))
            else setAfterPhotos(prev => prev.filter(u => u !== photoUrl))
            toast.success('Photo deleted')
            router.refresh()
        } finally {
            setDeletingUrl(null)
        }
    }

    function renderSection(label: string, type: 'before' | 'after', photos: string[], inputRef: React.RefObject<HTMLInputElement | null>) {
        const isUploading = uploadingType === type
        return (
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        {label} ({photos.length})
                    </h4>
                    <div>
                        <input
                            ref={inputRef}
                            type="file"
                            multiple
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            className="hidden"
                            onChange={(e) => handleUpload(type, e.target.files)}
                        />
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={uploadingType !== null}
                            onClick={() => inputRef.current?.click()}
                        >
                            {isUploading ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-2 h-3.5 w-3.5" />}
                            Upload {label}
                        </Button>
                    </div>
                </div>

                {photos.length === 0 ? (
                    <div className="border border-dashed rounded-lg p-6 text-center text-xs text-muted-foreground">
                        No {type} photos uploaded yet.
                    </div>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {photos.map((url) => (
                            <div key={url} className="relative aspect-square rounded-lg overflow-hidden bg-muted group border">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={url} alt={`${label} photo`} className="w-full h-full object-cover" />
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="icon-xs"
                                            className="absolute top-2 right-2 opacity-90 hover:opacity-100"
                                            disabled={deletingUrl === url}
                                            aria-label={`Delete ${type} photo`}
                                        >
                                            {deletingUrl === url ? (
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
                                                This will permanently remove this {type} photo from the treatment and storage.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                                            <AlertDialogAction
                                                onClick={() => handleDelete(url, type)}
                                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                            >
                                                Delete
                                            </AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        )
    }

    return (
        <Card className="md:col-span-2">
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Camera className="h-5 w-5" />
                    Before &amp; After Photos
                </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-2">
                {renderSection('Before', 'before', beforePhotos, beforeInputRef)}
                {renderSection('After', 'after', afterPhotos, afterInputRef)}
            </CardContent>
        </Card>
    )
}
