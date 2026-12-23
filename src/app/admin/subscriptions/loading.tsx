export default function AdminSubscriptionsLoading() {
    return (
        <div className="min-h-dvh bg-background text-foreground lg:flex" aria-busy="true" aria-label="Loading License Issuer Console">
            <aside className="hidden lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col border-r border-sidebar-border bg-sidebar p-4 space-y-4">
                <div className="h-10 rounded-lg bg-sidebar-accent animate-pulse" />
                <div className="space-y-2">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div key={i} className="h-9 rounded-lg bg-sidebar-accent/70 animate-pulse" />
                    ))}
                </div>
            </aside>
            <div className="min-w-0 flex-1">
                <div className="flex h-14 items-center justify-between border-b border-sidebar-border bg-sidebar px-3 lg:hidden">
                    <div className="h-5 w-28 rounded bg-sidebar-accent animate-pulse" />
                    <div className="h-9 w-9 rounded-lg bg-sidebar-accent animate-pulse" />
                </div>
                <main className="min-w-0 flex-1 px-3 py-4 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
                    <div className="mx-auto max-w-7xl space-y-6 animate-pulse">
                        <div className="space-y-2">
                            <div className="h-7 w-64 max-w-full rounded-md bg-muted" />
                            <div className="h-4 w-96 max-w-full rounded-md bg-muted/70" />
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                            {[1, 2, 3, 4].map((i) => (
                                <div key={i} className="h-24 rounded-xl border border-border bg-card" />
                            ))}
                        </div>
                        <div className="h-96 rounded-xl border border-border bg-card" />
                    </div>
                </main>
            </div>
        </div>
    )
}
