import { redirect } from "next/navigation"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { InvoiceForm } from "@/components/billing/InvoiceForm"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import Link from "next/link"

export default async function NewInvoicePage() {
    const ctx = await getActiveClinicContext()
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('billing:write')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">New Invoice</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to create invoices.
                </p>
            </div>
        )
    }

    return (
        <div className="max-w-4xl mx-auto space-y-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href="/billing"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">New Invoice</h1>
                    <p className="text-muted-foreground">
                        Create a new invoice for a patient.
                    </p>
                </div>
            </div>

            <InvoiceForm />
        </div>
    )
}
