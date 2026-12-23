'use client'

import { useState, useRef } from "react"
import { useRouter } from "next/navigation"
import { addTreatmentPhotos } from "@/actions/treatments"
import { uploadPrivateTreatmentPhoto } from "@/actions/storage-signed"
import { compressImageFile, IMAGE_COMPRESSION_PRESETS } from "@/lib/image-compression"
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

export interface TreatmentPhotoItem {
    path: string
    url: string
}

interface TreatmentPhotosProps {
    treatmentId: string
    initialBeforePhotos: TreatmentPhotoItem[]
    initialAfterPhotos: TreatmentPhotoItem[]
}

export function TreatmentPhotos({
    treatmentId,
    initialBeforePhotos,
    initialAfterPhotos,
}: TreatmentPhotosProps) {
    const router = useRouter()
    const [beforePhotos, setBeforePhotos] = useState<TreatmentPhotoItem[]>(initialBeforePhotos)
    const [afterPhotos, setAfterPhotos] = useState<TreatmentPhotoItem[]>(initialAfterPhotos)
    const [uploadingType, setUploadingType] = useState<'before' | 'after' | null>(null)
    const [deletingPath, setDeletingPath] = useState<string | null>(null)
    const beforeInputRef = useRef<HTMLInputElement>(null)
    const afterInputRef = useRef<HTMLInputElement>(null)

    async function handleUpload(type: 'before' | 'after', files: FileList | null) {
        if (!files || files.length === 0) return
        setUploadingType(type)
        try {
            const uploadedItems: TreatmentPhotoItem[] = []
            for (const file of Array.from(files)) {
                const compressed = await compressImageFile(file, IMAGE_COMPRESSION_PRESETS.treatmentPhoto)
                const fd = new FormData()
                fd.append('file', compressed)
                const uploaded = await uploadPrivateTreatmentPhoto(fd)
                if (!uploaded.success || !uploaded.path) {
                    toast.error(`Failed to upload ${file.name}: ${uploaded.error || 'Unknown error'}`)
                    continue
                }
                uploadedItems.push({ path: uploaded.path, url: uploaded.signedUrl || '' })
            }

            if (uploadedItems.length === 0) return

            const res = await addTreatmentPhotos(treatmentId, type, uploadedItems.map(i => i.path))
            if (!res.success) {
                toast.error(res.error || 'Failed to save photos')
                return
            }

            if (type === 'before') setBeforePhotos(prev => [...prev, ...uploadedItems])
            else setAfterPhotos(prev => [...prev, ...uploadedItems])

            toast.success(`Added ${uploadedItems.length} ${type} photo(s)`)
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

    async function handleDelete(photoPath: string, type: 'before' | 'after') {
        setDeletingPath(photoPath)
        try {
            const res = await deleteTreatmentPhoto(treatmentId, photoPath, type)
            if (!res.success) {
                toast.error(res.error || 'Failed to delete photo')
                return
            }
            if (type === 'before') setBeforePhotos(prev => prev.filter(p => p.path !== photoPath))
            else setAfterPhotos(prev => prev.filter(p => p.path !== photoPath))
            toast.success('Photo deleted')
            router.refresh()
        } finally {
            setDeletingPath(null)
        }
    }

    function renderSection(label: string, type: 'before' | 'after', photos: TreatmentPhotoItem[], inputRef: React.RefObject<HTMLInputElement | null>) {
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
                        {photos.map((photo) => (
                            <div key={photo.path} className="relative aspect-square rounded-lg overflow-hidden bg-muted group border">
                                {photo.url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={photo.url} alt={`${label} photo`} className="w-full h-full object-cover" />
                                ) : (
                                    <div className="flex items-center justify-center w-full h-full text-xs text-muted-foreground">Unavailable</div>
                                )}
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="icon-xs"
                                            className="absolute top-2 right-2 opacity-90 hover:opacity-100"
                                            disabled={deletingPath === photo.path}
                                            aria-label={`Delete ${type} photo`}
                                        >
                                            {deletingPath === photo.path ? (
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
                                                onClick={() => handleDelete(photo.path, type)}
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
