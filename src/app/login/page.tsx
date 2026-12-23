'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { toast } from 'sonner'
import { ArrowLeft, Loader2 } from 'lucide-react'
import Link from 'next/link'
import { getPostLoginRoute } from '@/actions/clinic'
import { isStaleServerActionError } from '@/lib/licensing/saas-admin-schema'
import { PublicLinksFooter } from '@/components/public/PublicLinksFooter'

export default function LoginPage() {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const supabase = createClient()

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)
        const rawNext = new URLSearchParams(window.location.search).get('next')?.trim() || ''
        const safeNext =
            rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.includes('\\')
                ? rawNext
                : ''
        let didSignIn = false
        let redirecting = false

        try {
            const { error } = await supabase.auth.signInWithPassword({
                email,
                password,
            })

            if (error) {
                if (error.message.toLowerCase().includes('email provider disabled') || error.message.toLowerCase().includes('email logins are disabled')) {
                    toast.error('Email logins are disabled in Supabase. Please turn ON "Enable Email provider" in Supabase Auth.')
                } else if (error.message.toLowerCase().includes('email not confirmed')) {
                    toast.error('Please verify your email address using the confirmation link sent to your inbox before signing in.')
                } else {
                    toast.error(error.message)
                }
                return
            }

            didSignIn = true
            toast.success('Logged in successfully')
            const targetRoute = await getPostLoginRoute()
            const destination =
                targetRoute === '/onboarding' && safeNext.includes('?')
                    ? `/onboarding${safeNext.slice(safeNext.indexOf('?'))}`
                    : targetRoute === '/onboarding'
                      ? targetRoute
                      : safeNext || targetRoute
            redirecting = true
            window.location.assign(destination)
        } catch (error) {
            if (isStaleServerActionError(error)) {
                if (didSignIn) {
                    redirecting = true
                    window.location.assign(safeNext || '/dashboard')
                    return
                }
                toast.error('A new version was deployed. Please refresh the page and try again.')
                return
            }
            toast.error('An unexpected error occurred')
        } finally {
            if (!redirecting) {
                setLoading(false)
            }
        }
    }

    return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-black overflow-x-hidden px-4 py-8 relative">
            {/* Abstract Gradient Background */}
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-teal-900/40 via-black to-black z-0" />
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,_var(--tw-gradient-stops))] from-blue-900/30 via-black to-black z-0" />

            {/* Animated ambient glow */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-teal-500/10 blur-[100px] rounded-full animate-pulse z-0" />

            <div className="relative z-10 w-full max-w-md flex items-center">
                <Link
                    href="/"
                    className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-gray-300 transition-colors hover:bg-white/5 hover:text-teal-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to Home
                </Link>
            </div>

            <Card className="w-full max-w-md border-white/10 bg-black/40 backdrop-blur-xl shadow-2xl relative z-10">
                <CardHeader className="space-y-2 text-center pb-8">
                    <div className="mx-auto w-12 h-12 bg-gradient-to-br from-teal-400 to-blue-500 rounded-xl flex items-center justify-center mb-2 shadow-lg shadow-teal-500/20">
                        <svg className="w-6 h-6 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.384-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
                        </svg>
                    </div>
                    <CardTitle className="text-3xl font-bold bg-gradient-to-r from-white to-gray-400 bg-clip-text text-transparent">
                        Welcome Back
                    </CardTitle>
                    <CardDescription className="text-gray-400 text-base">
                        Sign in to access your hospital dashboard
                    </CardDescription>
                </CardHeader>
                <form onSubmit={handleLogin}>
                    <CardContent className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="email" className="text-gray-300">Email Address</Label>
                            <Input
                                id="email"
                                type="email"
                                placeholder="doctor@example.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                                aria-required="true"
                                autoComplete="email"
                                className="bg-white/5 border-white/10 text-white placeholder:text-gray-600 focus:border-teal-500/50 focus:ring-teal-500/20 h-11"
                            />
                        </div>
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <Label htmlFor="password" className="text-gray-300">Password</Label>
                                <Link href="/forgot-password" className="text-xs text-teal-400 hover:text-teal-300">Forgot password?</Link>
                            </div>
                            <Input
                                id="password"
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                required
                                aria-required="true"
                                autoComplete="current-password"
                                className="bg-white/5 border-white/10 text-white focus:border-teal-500/50 focus:ring-teal-500/20 h-11"
                            />
                        </div>
                    </CardContent>
                    <CardFooter className="pt-4 pb-8 flex-col gap-3">
                        <Button className="w-full h-11 bg-gradient-to-r from-teal-400 to-blue-500 hover:from-teal-500 hover:to-blue-600 text-black font-semibold border-0 shadow-lg shadow-teal-500/25 transition-all duration-300 hover:scale-[1.02]" type="submit" disabled={loading}>
                            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : 'Sign In to Dashboard'}
                        </Button>
                        <p className="text-xs text-gray-400 text-center">
                            New doctor or hospital?{' '}
                            <Link href="/signup" className="text-teal-400 hover:text-teal-300 font-medium">
                                Create a Doctor&apos;s Pro account
                            </Link>
                        </p>
                    </CardFooter>
                </form>
            </Card>
            <PublicLinksFooter className="relative z-10 w-full max-w-2xl" />
        </div>
    )
}
