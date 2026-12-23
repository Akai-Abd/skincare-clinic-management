'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Lock, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { verifyPlatformAdminAccess } from '@/actions/saas-admin'
import {
    buildSafeAdminNextPath,
    isStaleServerActionError,
} from '@/lib/licensing/saas-admin-schema'
import { PublicLinksFooter } from '@/components/public/PublicLinksFooter'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const ADMIN_LOGIN_FOOTER_HREFS = ['/privacy', '/terms', '/security', '/cookies'] as const

interface AdminLoginClientProps {
    nextPath: string
}

export function AdminLoginClient({ nextPath }: AdminLoginClientProps) {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [errorMessage, setErrorMessage] = useState<string | null>(null)
    const supabase = createClient()

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault()
        setErrorMessage(null)
        setLoading(true)
        const target = buildSafeAdminNextPath(nextPath)
        let didSignIn = false
        let redirecting = false

        try {
            const { error } = await supabase.auth.signInWithPassword({
                email: email.trim(),
                password,
            })

            if (error) {
                setErrorMessage(error.message)
                return
            }

            didSignIn = true
            const access = await verifyPlatformAdminAccess()
            if (!access.authorized) {
                await supabase.auth.signOut()
                setErrorMessage(
                    'This account is not authorized for the SaaS Admin Console. Sign in with a confirmed platform operator email.',
                )
                return
            }

            toast.success('Signed in to SaaS Admin Console')
            redirecting = true
            // Full document navigation guarantees the fresh auth cookie reaches SSR guards
            // and clears Next.js Router Cache (staleTimes) without a push/refresh race.
            window.location.assign(target)
        } catch (error) {
            if (isStaleServerActionError(error)) {
                if (didSignIn) {
                    redirecting = true
                    window.location.assign(target)
                    return
                }
                setErrorMessage('A new version was deployed. Please refresh the page and try again.')
                return
            }
            setErrorMessage('An unexpected error occurred. Please try again.')
        } finally {
            if (!redirecting) {
                setLoading(false)
            }
        }
    }

    return (
        <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-x-hidden bg-slate-950 px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-teal-900/35 via-slate-950 to-slate-950" />
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,_var(--tw-gradient-stops))] from-slate-800/40 via-transparent to-transparent" />

            <div className="relative z-10 mb-5 w-full max-w-md">
                <Link
                    href="/"
                    className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-teal-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to site
                </Link>
            </div>

            <Card className="relative z-10 w-full max-w-md gap-4 border-slate-800 bg-slate-900/85 py-5 text-slate-100 shadow-2xl backdrop-blur-xl sm:gap-6 sm:py-6">
                <CardHeader className="space-y-2 text-center">
                    <div className="mx-auto mb-1 flex h-12 w-12 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/15 text-teal-300">
                        <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <CardTitle className="text-2xl font-semibold tracking-tight text-white">
                        SaaS Admin Console
                    </CardTitle>
                    <CardDescription className="text-slate-400">
                        Platform operator sign-in for subscriptions, hospitals, plans, coupons, and licensing.
                    </CardDescription>
                </CardHeader>

                <CardContent>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        {errorMessage && (
                            <div
                                role="alert"
                                className="rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-2.5 text-sm text-red-200"
                            >
                                {errorMessage}
                            </div>
                        )}

                        <div className="space-y-2">
                            <Label htmlFor="admin-email" className="text-slate-200">
                                Operator email
                            </Label>
                            <Input
                                id="admin-email"
                                type="email"
                                autoComplete="email"
                                required
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="operator@company.com"
                                className="border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus-visible:ring-teal-500"
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="admin-password" className="text-slate-200">
                                Password
                            </Label>
                            <Input
                                id="admin-password"
                                type="password"
                                autoComplete="current-password"
                                required
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="border-slate-700 bg-slate-950 text-white placeholder:text-slate-500 focus-visible:ring-teal-500"
                            />
                        </div>

                        <Button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-teal-600 text-white hover:bg-teal-500"
                        >
                            {loading ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                                    Verifying access...
                                </>
                            ) : (
                                <>
                                    <Lock className="mr-2 h-4 w-4" aria-hidden="true" />
                                    Sign in to Admin Panel
                                </>
                            )}
                        </Button>
                    </form>

                    <p className="mt-5 text-center text-xs text-slate-500">
                        Access is restricted to confirmed platform operator accounts configured via server allowlist.
                    </p>
                </CardContent>
            </Card>

            <PublicLinksFooter
                hrefs={ADMIN_LOGIN_FOOTER_HREFS}
                ariaLabel="Legal and security links"
                className="relative z-10 mt-6 w-full max-w-md"
            />
        </div>
    )
}
