import { Loader2 } from "lucide-react"

export function LoadingSpinner({ className }: { className?: string }) {
    return (
        <div className={`flex items-center justify-center w-full h-full min-h-[200px] ${className}`}>
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
    )
}
