import { LoadingSpinner } from "@/components/ui/loading-spinner"

export default function DashboardLoading() {
    return (
        <div className="p-6 space-y-4">
            <div className="h-8 w-48 bg-muted rounded animate-pulse" />
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-32 bg-muted rounded animate-pulse" />
                ))}
            </div>
            <div className="h-96 bg-muted rounded animate-pulse" />
        </div>
    )
}
