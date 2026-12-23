'use client'

import { Button } from "@/components/ui/button"
import { Printer, ArrowLeft } from "lucide-react"
import Link from "next/link"
import { format } from "date-fns"

import { Patient, Doctor } from "@/types"

interface PrescriptionItem {
    id: string
    medicine_name: string
    instructions?: string
    dosage: string
    frequency: string
    duration: string
}

interface Props {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    prescription: any // Joined data structure
    patient: Patient
    doctor: Doctor
    items: PrescriptionItem[]
}

export function PrescriptionPrintTemplate({ prescription, patient, doctor, items }: Props) {
    const printSettings = (doctor?.print_settings && typeof doctor.print_settings === 'object' && !Array.isArray(doctor.print_settings))
        ? (doctor.print_settings as { headerText?: string; footerText?: string; showLogo?: boolean; primaryColor?: string })
        : {}
    const brandColor = printSettings.primaryColor || '#0f766e'
    const showLogo = printSettings.showLogo !== false && Boolean(doctor?.clinic_logo_url)
    return (
        <div className="min-h-screen bg-white text-black p-3 sm:p-6 md:p-8 print:p-0">
            {/* No-Print Controls */}
            <div className="max-w-[21cm] mx-auto mb-6 sm:mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
                <Button variant="outline" asChild className="w-full sm:w-auto">
                    <Link href={`/patients/${patient.id}`}>
                        <ArrowLeft className="mr-2 h-4 w-4" /> Back to Patient
                    </Link>
                </Button>
                <Button onClick={() => typeof window !== 'undefined' && window.print()} className="w-full sm:w-auto">
                    <Printer className="mr-2 h-4 w-4" /> Print Prescription
                </Button>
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
                        <h2 className="text-lg sm:text-xl font-bold">{doctor?.full_name}</h2>
                        <p className="text-xs sm:text-sm text-gray-600">{doctor?.specialization}</p>
                        {doctor?.email && <p className="text-xs sm:text-sm text-gray-600 break-all">{doctor.email}</p>}
                    </div>
                </header>
                {printSettings.headerText && (
                    <div className="mb-6 text-center text-sm italic text-gray-600 border-b pb-2">
                        {printSettings.headerText}
                    </div>
                )}

                {/* Patient Details */}
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-between sm:items-end print:flex-row print:justify-between mb-6 sm:mb-8 border-b border-gray-200 pb-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-8 gap-y-1.5 sm:gap-y-2 text-sm">
                        <div><span className="font-bold">Name:</span> {patient.full_name}</div>
                        <div><span className="font-bold">Age/Gender:</span> {patient.age} / {patient.gender}</div>
                        <div><span className="font-bold">ID:</span> {patient.patient_code}</div>
                        <div><span className="font-bold">Date:</span> {format(new Date(prescription.created_at), "dd MMM yyyy")}</div>
                    </div>
                    {prescription.appointment_id && (
                        <div className="text-sm text-gray-500">
                            Appt ID: {prescription.appointment_id.slice(0, 8)}
                        </div>
                    )}
                </div>

                {/* Diagnosis/Notes */}
                {prescription.notes && (
                    <div className="mb-6">
                        <h3 className="font-bold text-sm uppercase text-gray-500 mb-1">Diagnosis / Clinical Notes</h3>
                        <p className="text-base">{prescription.notes}</p>
                    </div>
                )}

                {/* Rx Symbol */}
                <div className="mb-4">
                    <span className="text-4xl font-serif font-bold italic">Rx</span>
                </div>

                {/* Medicine List */}
                <div className="flex-1 overflow-x-auto print:overflow-visible">
                    <table className="w-full min-w-[460px] print:min-w-0 text-left border-collapse">
                        <thead>
                            <tr className="border-b-2 border-gray-100 text-sm uppercase text-gray-500">
                                <th className="py-2 w-[40%]">Medicine</th>
                                <th className="py-2">Dosage</th>
                                <th className="py-2">Frequency</th>
                                <th className="py-2">Duration</th>
                            </tr>
                        </thead>
                        <tbody className="text-base">
                            {items && items.map((item, index) => (
                                <tr key={item.id} className="border-b border-gray-50">
                                    <td className="py-3 pr-2">
                                        <div className="font-bold">{index + 1}. {item.medicine_name}</div>
                                        {item.instructions && (
                                            <div className="text-sm text-gray-500 italic mt-0.5">Instruction: {item.instructions}</div>
                                        )}
                                    </td>
                                    <td className="py-3 align-top">{item.dosage}</td>
                                    <td className="py-3 align-top">{item.frequency}</td>
                                    <td className="py-3 align-top">{item.duration}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Footer / Signature */}
                <div className="mt-10 sm:mt-12 pt-6 sm:pt-8 flex flex-col gap-6 sm:flex-row sm:justify-between sm:items-end print:flex-row print:justify-between print:items-end">
                    <div className="text-xs text-gray-500 space-y-1 break-words">
                        {prescription.verification_code && (
                            <p className="font-mono text-gray-700 break-all">
                                Verify authenticity:{' '}
                                <span className="font-semibold">{prescription.verification_code}</span>{' '}
                                <span className="text-gray-400">
                                    (/rx/verify/{prescription.verification_code})
                                </span>
                            </p>
                        )}
                        {printSettings.footerText && (
                            <p className="mb-1 whitespace-pre-line">{printSettings.footerText}</p>
                        )}
                        <p className="text-gray-400">Generated on {format(new Date(), "PPpp")}</p>
                    </div>
                    <div className="sm:text-center print:text-center shrink-0">
                        <div className="h-12 sm:h-16 mb-2">
                            {/* Signature Placeholder */}
                        </div>
                        <div className="border-t border-black w-full sm:w-48 print:w-48 pt-2 font-bold">
                            Doctor&apos;s Signature
                        </div>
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
