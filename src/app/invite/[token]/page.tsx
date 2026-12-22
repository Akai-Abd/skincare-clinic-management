'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { acceptClinicInvitation } from '@/actions/public-flows'
import { getPostLoginRoute } from '@/actions/clinic'
import { toast } from 'sonner'
import { CheckCircle2, Loader2, UsersRound } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'

export default function AcceptInvitePage() {
    const params = useParams<{ token: string }>()
    const router = useRouter()
    const [loading, setLoading] = useState(false)
    const [accepted, setAccepted] = useState(false)
    const [errorMsg, setErrorMsg] = useState<string | null>(null)

    async function handleAccept() {
        setLoading(true)
        setErrorMsg(null)
        try {
            const res = await acceptClinicInvitation(String(params.token || ''))
            if (!res.success) {
                setErrorMsg(res.error || 'Could not accept invitation')
                toast.error(res.error || 'Could not accept invitation')
                return
            }
            setAccepted(true)
            toast.success('Joined hospital successfully!')
            const targetRoute = await getPostLoginRoute()
            setTimeout(() => router.push(targetRoute), 1200)
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
            <Card className="w-full max-w-md text-center">
                <CardHeader>
                    {accepted ? (
                        <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                    ) : (
                        <UsersRound className="w-10 h-10 text-teal-500 mx-auto" />
                    )}
                    <CardTitle>{accepted ? 'Welcome to the Team!' : `Join Hospital on ${APP_BRAND.name}`}</CardTitle>
                    <CardDescription>
                        {accepted
                            ? 'Redirecting you to your hospital workspace…'
                            : 'Sign in with the invited email address, then click Accept Invitation.'}
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    {errorMsg && (
                        <p className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded p-2.5">
                            {errorMsg}
                        </p>
                    )}
                    {!accepted && (
                        <>
                            <Button className="w-full" onClick={handleAccept} disabled={loading}>
                                {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                                Accept Invitation
                            </Button>
                            <div className="flex justify-center gap-4 text-xs text-muted-foreground pt-1">
                                <Link href="/login" className="hover:text-foreground underline">Sign in</Link>
                                <Link href="/signup" className="hover:text-foreground underline">Create account</Link>
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
