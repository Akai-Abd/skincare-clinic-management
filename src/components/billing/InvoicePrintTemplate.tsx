'use client'

import { Button } from "@/components/ui/button"
import { Printer, ArrowLeft, Loader2 } from "lucide-react"
import Link from "next/link"
import { format } from "date-fns"
import { useState } from "react"
import { markInvoicePaid } from "@/actions/invoices"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Invoice, Patient, Doctor, InvoiceItem } from "@/types"

interface Props {
    invoice: Invoice
    patient: Patient
    doctor: Doctor
    items: InvoiceItem[]
}

export function InvoicePrintTemplate({ invoice, patient, doctor, items }: Props) {
    const [loading, setLoading] = useState(false)
    const router = useRouter()
    const printSettings = (doctor?.print_settings && typeof doctor.print_settings === 'object' && !Array.isArray(doctor.print_settings))
        ? (doctor.print_settings as { headerText?: string; footerText?: string; showLogo?: boolean; primaryColor?: string })
        : {}
    const brandColor = printSettings.primaryColor || '#0f766e'
    const showLogo = printSettings.showLogo !== false && Boolean(doctor?.clinic_logo_url)

    async function markAsPaid() {
        setLoading(true)
        try {
            const res = await markInvoicePaid(invoice.id)
            if (!res.success) {
                toast.error(res.error || "Failed to update invoice")
                return
            }
            toast.success("Invoice marked as paid")
            router.refresh()
        } catch {
            toast.error("Failed to update invoice")
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-screen bg-white text-black p-3 sm:p-6 md:p-8 print:p-0">
            {/* No-Print Controls */}
            <div className="max-w-[21cm] mx-auto mb-6 sm:mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
                <Button variant="outline" asChild className="w-full sm:w-auto">
                    <Link href="/billing">
                        <ArrowLeft className="mr-2 h-4 w-4" /> Back to Invoices
                    </Link>
                </Button>
                <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
                    {invoice.status !== 'paid' && (
                        <Button variant="secondary" onClick={markAsPaid} disabled={loading} className="w-full sm:w-auto">
                            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Mark as Paid
                        </Button>
                    )}
                    <Button onClick={() => typeof window !== 'undefined' && window.print()} className="w-full sm:w-auto">
                        <Printer className="mr-2 h-4 w-4" /> Print Invoice
                    </Button>
                </div>
            </div>

            {/* A4 Paper Container */}
            <div className="max-w-[21cm] mx-auto bg-white print:p-0 sm:min-h-[29.7cm] relative flex flex-col">

                {/* Header */}
                <header className="border-b-2 pb-4 mb-6 flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-start print:flex-row print:justify-between" style={{ borderColor: brandColor }}>
                    <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                        {showLogo && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={doctor.clinic_logo_url} alt="Hospital Logo" className="w-12 h-12 sm:w-14 sm:h-14 object-contain shrink-0" />
                        )}
                        <div className="min-w-0">
                            <h1 className="text-xl sm:text-3xl print:text-3xl font-bold tracking-tight uppercase break-words" style={{ color: brandColor }}>{doctor?.clinic_name || "Doctor's Pro Hospital"}</h1>
                            {doctor?.clinic_address && <p className="text-xs sm:text-sm text-gray-600 mt-1 whitespace-pre-line">{doctor.clinic_address}</p>}
                            {doctor?.phone && <p className="text-xs sm:text-sm text-gray-600">Ph: {doctor.phone}</p>}
                        </div>
                    </div>
                    <div className="sm:text-right print:text-right shrink-0">
                        <h2 className="text-2xl sm:text-4xl print:text-4xl font-bold text-gray-800 uppercase tracking-widest">Invoice</h2>
                        <p className="text-sm sm:text-base text-gray-600 mt-1 sm:mt-2">#{invoice.invoice_number}</p>
                        <p className="text-xs sm:text-sm text-gray-500">{format(new Date(invoice.created_at), "dd MMM yyyy")}</p>
                    </div>
                </header>
                {printSettings.headerText && (
                    <div className="mb-6 text-center text-sm italic text-gray-600 border-b pb-2">
                        {printSettings.headerText}
                    </div>
                )}

                {/* Bill To */}
                <div className="mb-8">
                    <h3 className="text-xs font-bold uppercase text-gray-400 mb-2">Bill To</h3>
                    <div className="text-sm">
                        <p className="font-bold text-lg">{patient?.full_name || 'Unknown Patient'}</p>
                        {(patient?.address_street || patient?.address_city) && (
                            <p>{[patient?.address_street, patient?.address_city].filter(Boolean).join(', ')}</p>
                        )}
                        <p>{patient?.phone}</p>
                    </div>
                </div>

                {/* Items */}
                <div className="flex-1 overflow-x-auto print:overflow-visible">
                    <table className="w-full min-w-[420px] print:min-w-0 text-left border-collapse">
                        <thead>
                            <tr className="border-b-2 border-gray-800 text-sm uppercase text-gray-600 font-bold">
                                <th className="py-2 w-[50%]">Description</th>
                                <th className="py-2 text-center">Qty</th>
                                <th className="py-2 text-right">Price</th>
                                <th className="py-2 text-right">Total</th>
                            </tr>
                        </thead>
                        <tbody className="text-sm">
                            {items && items.map((item) => (
                                <tr key={item.id} className="border-b border-gray-100">
                                    <td className="py-3 pr-2 font-medium">{item.description}</td>
                                    <td className="py-3 text-center">{item.quantity}</td>
                                    <td className="py-3 text-right">₹{(item.unit_price ?? 0).toFixed(2)}</td>
                                    <td className="py-3 text-right font-bold">₹{((item.quantity ?? 0) * (item.unit_price ?? 0)).toFixed(2)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Totals */}
                <div className="flex justify-end mt-4">
                    <div className="w-full sm:w-64 print:w-64 space-y-2">
                        <div className="flex justify-between text-sm py-2 border-b border-gray-100">
                            <span className="font-medium text-gray-600">Subtotal</span>
                            <span>₹{invoice.total?.toFixed(2) || "0.00"}</span>
                        </div>
                        {/* Tax example
                        <div className="flex justify-between text-sm py-2 border-b border-gray-100">
                            <span className="font-medium text-gray-600">Tax (0%)</span>
                            <span>$0.00</span>
                        </div>
                        */}
                        <div className="flex justify-between text-xl font-bold py-4 border-t-2 border-black">
                            <span>Total</span>
                            <span>₹{invoice.total?.toFixed(2) || "0.00"}</span>
                        </div>
                    </div>
                </div>

                {/* Payment Info */}
                <div className="mt-8 pt-8 border-t border-gray-200">
                    <div className="flex flex-col gap-6 sm:flex-row sm:justify-between sm:items-end print:flex-row print:justify-between print:items-end">
                        <div className="text-sm text-gray-500">
                            <p className="font-bold text-black mb-1">Payment Method: {invoice.payment_method}</p>
                            <p>Status: <span className="uppercase font-bold">{invoice.status}</span></p>
                        </div>
                        <div className="sm:text-center print:text-center">
                            <div className="h-12 sm:h-16 mb-2">
                                {/* Signature */}
                            </div>
                            <div className="border-t border-black w-full sm:w-48 print:w-48 pt-2 font-bold text-sm">
                                Authorized Signatory
                            </div>
                        </div>
                    </div>
                    <div className="mt-8 text-center text-xs text-gray-500 whitespace-pre-line">
                        {printSettings.footerText || "Thank you for your business."}
                    </div>
                </div>

            </div>

            {/* Print CSS */}
            <style jsx global>{`
                @media print {
                    @page { margin: 0; size: auto; }
                    body { background: white; color: black; }
                    .print\\:hidden { display: none !important; }
                    .print\\:p-0 { padding: 0 !important; }
                }
            `}</style>
        </div>
    )
}
