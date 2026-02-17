import { createClient } from "@/lib/supabase/server"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Calendar, User } from "lucide-react"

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
                        <Card key={item.id} className="overflow-hidden">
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
                                        <div className="aspect-square bg-muted rounded-md overflow-hidden relative">
                                            {item.before_photos?.[0] ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/treatment-photos/${item.before_photos[0]}`}
                                                    alt="Before"
                                                    className="object-cover w-full h-full hover:scale-105 transition-transform"
                                                />
                                            ) : (
                                                <div className="flex items-center justify-center h-full text-xs text-muted-foreground">No Photo</div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="space-y-1">
                                        <span className="text-xs font-semibold text-muted-foreground uppercase">After</span>
                                        <div className="aspect-square bg-muted rounded-md overflow-hidden relative">
                                            {item.after_photos?.[0] ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/treatment-photos/${item.after_photos[0]}`}
                                                    alt="After"
                                                    className="object-cover w-full h-full hover:scale-105 transition-transform"
                                                />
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
                    ))}
                </div>
            )}
        </div>
    )
}
