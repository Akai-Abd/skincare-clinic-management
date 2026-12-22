import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Gallery & Results" }
import { GalleryCard } from "@/components/app/GalleryCard"

export default async function ResultsPage() {
    const supabase = await createClient()

    // Fetch treatments that have photos (either before or after) directly via Postgres array filtering
    const { data: treatments, error } = await supabase
        .from('treatments')
        .select('*, patients(full_name)')
        .or('before_photos.neq.{},after_photos.neq.{}')
        .order('treatment_date', { ascending: false })
        .limit(100)

    if (error) {
        console.error('Error fetching treatment results:', error)
    }

    const galleryItems = treatments || []

    return (
        <div className="flex flex-col gap-6 p-6">
            <div>
                <h1 className="text-3xl font-bold tracking-tight">Gallery & Results</h1>
                <p className="text-muted-foreground">Before and after transformations.</p>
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
