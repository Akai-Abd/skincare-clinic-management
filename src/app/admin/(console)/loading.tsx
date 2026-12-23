export default function AdminConsoleLoading() {
    return (
        <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading admin view">
            <div className="space-y-2">
                <div className="h-7 w-48 rounded-md bg-muted" />
                <div className="h-4 w-80 max-w-full rounded-md bg-muted/70" />
            </div>
            <div className="grid gap-3 min-[420px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-28 rounded-xl border border-border bg-card p-5" />
                ))}
            </div>
            <div className="h-96 rounded-xl border border-border bg-card" />
        </div>
    )
}
