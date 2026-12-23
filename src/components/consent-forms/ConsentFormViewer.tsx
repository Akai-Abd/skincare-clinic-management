'use client'

import { useState } from "react"
import { ConsentForm } from "@/types"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { SignaturePad } from "./SignaturePad"
import { signConsentForm, updateConsentFormStatus } from "@/actions/consent-forms"
import { createConsentSigningLink } from "@/actions/public-flows"
import { toast } from "sonner"
import { useRouter } from "next/navigation"
import { format } from "date-fns"
import { FileText, User, Calendar, CheckCircle2, XCircle, Clock, Printer, AlertTriangle, Link2, Copy } from "lucide-react"

interface ConsentFormViewerProps {
    form: ConsentForm
}

const statusConfig: Record<string, { color: string; icon: React.ReactNode; label: string }> = {
    pending: { color: "bg-amber-500/15 text-amber-500 border-amber-500/20", icon: <Clock className="h-4 w-4" />, label: "Pending" },
    signed: { color: "bg-emerald-500/15 text-emerald-500 border-emerald-500/20", icon: <CheckCircle2 className="h-4 w-4" />, label: "Signed" },
    declined: { color: "bg-red-500/15 text-red-500 border-red-500/20", icon: <XCircle className="h-4 w-4" />, label: "Declined" },
    expired: { color: "bg-gray-500/15 text-gray-400 border-gray-500/20", icon: <AlertTriangle className="h-4 w-4" />, label: "Expired" },
}

export function ConsentFormViewer({ form }: ConsentFormViewerProps) {
    const [signedByName, setSignedByName] = useState("")
    const [signatureData, setSignatureData] = useState<string | null>(null)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [signingLink, setSigningLink] = useState<string | null>(null)
    const [generatingLink, setGeneratingLink] = useState(false)
    const router = useRouter()
    const status = statusConfig[form.status] || statusConfig.pending

    const handleCreateSigningLink = async () => {
        setGeneratingLink(true)
        try {
            const res = await createConsentSigningLink(form.id, 72)
            if (!res.success || !res.signingPath) {
                toast.error(res.error || "Could not generate signing link")
                return
            }
            const fullUrl =
                typeof window !== "undefined"
                    ? `${window.location.origin}${res.signingPath}`
                    : res.signingPath
            setSigningLink(fullUrl)
            toast.success("Remote signing link created (expires in 72 hours)")
        } finally {
            setGeneratingLink(false)
        }
    }

    const handleSign = async () => {
        if (!signatureData || !signedByName.trim()) {
            toast.error("Please provide your name and signature.")
            return
        }
        setIsSubmitting(true)
        const result = await signConsentForm(form.id, {
            signature_data: signatureData,
            signed_by_name: signedByName.trim(),
        })
        setIsSubmitting(false)
        if (result.error) {
            toast.error(result.error)
        } else {
            toast.success("Consent form signed successfully!")
            router.refresh()
        }
    }

    const handleDecline = async () => {
        setIsSubmitting(true)
        const result = await updateConsentFormStatus(form.id, 'declined')
        setIsSubmitting(false)
        if (result.error) {
            toast.error(result.error)
        } else {
            toast.success("Consent form declined.")
            router.refresh()
        }
    }

    return (
        <div className="space-y-6">
            {/* Status Bar */}
            <Card className="border-t-4 border-teal-500 bg-gradient-to-br from-background to-muted/20">
                <CardContent className="pt-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
                            <Badge variant="outline" className={`${status.color} flex items-center gap-1.5 px-3 py-1`}>
                                {status.icon}
                                {status.label}
                            </Badge>
                            <Badge variant="outline" className="capitalize">{form.form_type}</Badge>
                        </div>
                        <Button variant="outline" size="sm" onClick={() => window.print()} className="w-full sm:w-auto">
                            <Printer className="h-4 w-4 mr-1" />
                            Print / PDF
                        </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-4 text-xs text-muted-foreground">
                        <div className="flex items-center gap-1">
                            <div className="w-2 h-2 rounded-full bg-teal-500" />
                            Created {form.created_at ? format(new Date(form.created_at), "dd MMM yyyy") : "—"}
                        </div>
                        <div className="flex-1 border-t border-dashed border-white/10" />
                        {form.status === 'signed' && form.signed_at ? (
                            <div className="flex items-center gap-1">
                                <div className="w-2 h-2 rounded-full bg-emerald-500" />
                                Signed {format(new Date(form.signed_at), "dd MMM yyyy, hh:mm a")}
                            </div>
                        ) : form.status === 'declined' ? (
                            <div className="flex items-center gap-1">
                                <div className="w-2 h-2 rounded-full bg-red-500" />
                                Declined
                            </div>
                        ) : (
                            <div className="flex items-center gap-1">
                                <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                                Awaiting signature
                            </div>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* Split View */}
            <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
                {/* Left: Content */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <FileText className="h-5 w-5 text-teal-400" />
                            {form.title}
                        </CardTitle>
                        {form.treatments && (
                            <CardDescription>Linked to treatment: {form.treatments.treatment_name}</CardDescription>
                        )}
                    </CardHeader>
                    <CardContent>
                        <div className="whitespace-pre-wrap text-sm text-muted-foreground leading-relaxed">
                            {form.content || <span className="italic">No content provided.</span>}
                        </div>
                        {form.status === 'signed' && (form.signature_url || form.signature_data) && (
                            <div className="mt-8 pt-6 border-t">
                                <h4 className="text-sm font-medium mb-3">Signature</h4>
                                <div className="bg-muted/20 rounded-lg p-4 inline-block">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={form.signature_url || form.signature_data || ''} alt="Signature" className="max-h-24" />
                                </div>
                                <p className="text-sm text-muted-foreground mt-2">
                                    Signed by: <span className="font-medium text-foreground">{form.signed_by_name}</span>
                                </p>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Right: Patient + Signature */}
                <div className="space-y-4">
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm flex items-center gap-2">
                                <User className="h-4 w-4 text-blue-400" />
                                Patient Information
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="flex items-center gap-3">
                                <Avatar className="h-10 w-10 border border-white/10">
                                    <AvatarImage src={form.patients?.profile_photo_url} />
                                    <AvatarFallback className="bg-gradient-to-br from-teal-500 to-blue-600 text-white font-bold text-xs">
                                        {form.patients?.full_name?.substring(0, 2).toUpperCase() || "PT"}
                                    </AvatarFallback>
                                </Avatar>
                                <div>
                                    <p className="font-medium text-sm">{form.patients?.full_name || "—"}</p>
                                    <p className="text-xs text-muted-foreground">{form.patients?.patient_code}</p>
                                </div>
                            </div>
                            {form.expires_at && (
                                <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                                    <Calendar className="h-3 w-3" />
                                    Expires: {format(new Date(form.expires_at), "dd MMM yyyy")}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {form.status === 'pending' && (
                        <Card className="border-t-4 border-amber-500">
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm">Sign this Form</CardTitle>
                                <CardDescription className="text-xs">Draw your signature below</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div>
                                    <label className="text-xs text-muted-foreground block mb-1.5">Full Name</label>
                                    <Input placeholder="Enter signer's full name" value={signedByName} onChange={(e) => setSignedByName(e.target.value)} />
                                </div>
                                <div>
                                    <label className="text-xs text-muted-foreground block mb-1.5">Signature</label>
                                    <SignaturePad onSave={setSignatureData} width={340} height={160} />
                                </div>
                                <div className="flex gap-2">
                                    <Button className="flex-1 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500" onClick={handleSign} disabled={isSubmitting || !signatureData || !signedByName.trim()}>
                                        <CheckCircle2 className="h-4 w-4 mr-2" />
                                        {isSubmitting ? "Signing..." : "Sign Consent"}
                                    </Button>
                                    <Button variant="outline" className="text-red-400 border-red-500/20 hover:bg-red-500/10" onClick={handleDecline} disabled={isSubmitting}>
                                        <XCircle className="h-4 w-4 mr-1" />
                                        Decline
                                    </Button>
                                </div>
                                <div className="pt-3 border-t space-y-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="w-full"
                                        disabled={generatingLink}
                                        onClick={handleCreateSigningLink}
                                    >
                                        <Link2 className="h-3.5 w-3.5 mr-1.5" />
                                        {generatingLink ? "Generating..." : "Create Remote Signing Link"}
                                    </Button>
                                    {signingLink && (
                                        <div className="flex items-center justify-between gap-2 p-2 rounded border border-teal-500/30 bg-teal-500/5 text-xs">
                                            <span className="truncate font-mono">{signingLink}</span>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                className="h-6 px-2 shrink-0"
                                                onClick={async () => {
                                                    try {
                                                        await navigator.clipboard.writeText(signingLink)
                                                        toast.success("Signing link copied")
                                                    } catch {
                                                        toast.error("Could not copy link — copy it manually")
                                                    }
                                                }}
                                            >
                                                <Copy className="h-3 w-3" />
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    )}
                </div>
            </div>
        </div>
    )
}
