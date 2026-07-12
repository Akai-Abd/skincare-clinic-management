import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Gallery & Results" }
import { GalleryCard } from "@/components/app/GalleryCard"

export default async function ResultsPage() {
    const supabase = await createClient()

    // Fetch treatments that have photos (either before or after)
    // Note: we're doing a client-side filter or complex query might be needed if arrays are empty. 
    // For now fetch all recent treatments and filter in render if minimal data, 
    // or better: use .not('before_photos', 'is', null)

    const { data: treatments } = await supabase
        .from('treatments')
        .select('*, patients(full_name)')
        // .not('before_photos', 'is', null) // Filter where photos exist
        .order('treatment_date', { ascending: false })
        .limit(100)

    // Simple check for photos
    const galleryItems = treatments?.filter(t =>
        (t.before_photos && t.before_photos.length > 0) ||
        (t.after_photos && t.after_photos.length > 0)
    ) || []

    return (
        <div className="flex flex-col gap-6 p-6">
            <div>
                <h1 className="text-3xl font-bold tracking-tight">Gallery & Results</h1>
                <p className="text-muted-foreground">Before and after transformations.</p>
            </div>

            {galleryItems.length === 0 ? (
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
