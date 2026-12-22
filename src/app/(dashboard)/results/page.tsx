import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { extractStoragePath, getSignedAssetUrls } from "@/lib/storage-urls"

export const metadata: Metadata = { title: "Gallery & Results" }
import { GalleryCard } from "@/components/app/GalleryCard"

export default async function ResultsPage() {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('treatments:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Gallery & Results</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view clinical photos or results.
                </p>
            </div>
        )
    }

    // Fetch treatments that have photos (either before or after) directly via Postgres array filtering
    const { data: treatments, error } = await supabase
        .from('treatments')
        .select('*, patients(full_name)')
        .eq('clinic_id', ctx.clinicId)
        .or('before_photos.neq.{},after_photos.neq.{}')
        .order('treatment_date', { ascending: false })
        .limit(100)

    if (error) {
        console.error('Error fetching treatment results:', error)
    }

    const rawItems = treatments || []
    const allPaths = rawItems
        .flatMap(item => [
            ...(Array.isArray(item.before_photos) ? [item.before_photos[0]] : []),
            ...(Array.isArray(item.after_photos) ? [item.after_photos[0]] : []),
        ])
        .filter((v): v is string => typeof v === 'string' && v.length > 0)
        .map(v => extractStoragePath(v, 'treatment-photos'))
        .filter((p): p is string => Boolean(p))
    const signedMap = await getSignedAssetUrls(
        supabase,
        'treatment-photos',
        allPaths,
        [ctx.clinicId, ctx.userId],
        300
    )
    const resolveFirst = (arr?: string[]) => {
        const first = Array.isArray(arr) ? arr[0] : undefined
        if (!first) return []
        const p = extractStoragePath(first, 'treatment-photos')
        return [p ? (signedMap.get(p) ?? '') : '']
    }

    const galleryItems = rawItems.map(item => ({
        ...item,
        before_signed_urls: resolveFirst(item.before_photos as string[] | undefined),
        after_signed_urls: resolveFirst(item.after_photos as string[] | undefined),
    }))

    return (
        <div className="flex flex-col gap-5 sm:gap-6">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Gallery & Results</h1>
                <p className="text-sm text-muted-foreground">Before and after transformations.</p>
            </div>

            {error ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                    Failed to load treatment gallery. Please refresh or check database logs.
                </div>
            ) : galleryItems.length === 0 ? (
                <div className="text-center py-20 text-muted-foreground">
                    No photos uploaded yet. Start adding photos in Treatments.
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {galleryItems.map((item) => (
                        <GalleryCard key={item.id} item={item} />
                    ))}
                </div>
            )}
        </div>
    )
}
