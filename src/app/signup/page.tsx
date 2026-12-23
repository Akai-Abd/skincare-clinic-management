'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from '@/components/ui/card'
import { toast } from 'sonner'
import { ArrowLeft, Loader2, Stethoscope } from 'lucide-react'
import { APP_BRAND } from '@/lib/brand'
import { PublicLinksFooter } from '@/components/public/PublicLinksFooter'

export default function SignupPage() {
    const [fullName, setFullName] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [subscriptionQuery, setSubscriptionQuery] = useState('')
    const router = useRouter()
    const supabase = createClient()

    useEffect(() => {
        const params = new URLSearchParams(window.location.search)
        const plan = params.get('plan')?.trim() || ''
        const coupon = params.get('coupon')?.trim() || ''
        const nextParams = new URLSearchParams()
        if (plan) nextParams.set('plan', plan)
        if (coupon) nextParams.set('coupon', coupon)
        const qs = nextParams.toString()
        if (qs) setSubscriptionQuery(`?${qs}`)
    }, [])

    const handleSignup = async (e: React.FormEvent) => {
        e.preventDefault()
        if (password.length < 8) {
            toast.error('Password must be at least 8 characters')
            return
        }
        setLoading(true)
        try {
            const { data, error } = await supabase.auth.signUp({
                email,
                password,
                options: {
                    data: { full_name: fullName.trim() },
                },
            })
            if (error) {
                toast.error(error.message)
                return
            }
            if (data.session) {
                toast.success('Account created! Let’s set up your hospital.')
                router.push(`/onboarding${subscriptionQuery}`)
                router.refresh()
            } else {
                toast.success('Account created! Please check your email to confirm, then sign in.')
                router.push(
                    subscriptionQuery
                        ? `/login?next=${encodeURIComponent(`/settings/subscription${subscriptionQuery}`)}`
                        : '/login',
                )
            }
        } catch {
            toast.error('Unexpected error creating account')
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-black overflow-x-hidden px-4 py-8 relative">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-teal-900/40 via-black to-black z-0" />
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,_var(--tw-gradient-stops))] from-blue-900/30 via-black to-black z-0" />

            <div className="relative z-10 w-full max-w-md flex items-center">
                <Link
                    href="/"
                    className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-gray-300 transition-colors hover:bg-white/5 hover:text-teal-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to Home
                </Link>
            </div>

            <Card className="w-full max-w-md border-white/10 bg-black/50 backdrop-blur-xl shadow-2xl relative z-10">
                <CardHeader className="space-y-2 text-center pb-6">
                    <div className="mx-auto w-12 h-12 bg-gradient-to-br from-teal-400 to-blue-500 rounded-xl flex items-center justify-center mb-2 shadow-lg shadow-teal-500/20">
                        <Stethoscope className="w-6 h-6 text-black" />
                    </div>
                    <CardTitle className="text-3xl font-bold bg-gradient-to-r from-white to-gray-400 bg-clip-text text-transparent">
                        Join {APP_BRAND.name}
                    </CardTitle>
                    <CardDescription className="text-gray-400 text-sm">
                        Built for every specialty — set up your solo or multi-doctor hospital in minutes.
                    </CardDescription>
                </CardHeader>
                <form onSubmit={handleSignup}>
                    <CardContent className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="fullName" className="text-gray-300">Doctor / Admin Name</Label>
                            <Input
                                id="fullName"
                                required
                                placeholder="Dr. Priya Sharma"
                                value={fullName}
                                onChange={e => setFullName(e.target.value)}
                                className="bg-white/5 border-white/10 text-white placeholder:text-gray-500 h-11"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="email" className="text-gray-300">Email Address</Label>
                            <Input
                                id="email"
                                type="email"
                                required
                                placeholder="doctor@hospital.com"
                                value={email}
                                onChange={e => setEmail(e.target.value)}
                                autoComplete="email"
                                className="bg-white/5 border-white/10 text-white placeholder:text-gray-500 h-11"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="password" className="text-gray-300">Password (min 8 chars)</Label>
                            <Input
                                id="password"
                                type="password"
                                required
                                minLength={8}
                                value={password}
                                onChange={e => setPassword(e.target.value)}
                                autoComplete="new-password"
                                className="bg-white/5 border-white/10 text-white h-11"
                            />
                        </div>
                    </CardContent>
                    <CardFooter className="pt-4 pb-6 flex-col gap-3">
                        <Button
                            type="submit"
                            disabled={loading}
                            className="w-full h-11 bg-gradient-to-r from-teal-400 to-blue-500 hover:from-teal-500 hover:to-blue-600 text-black font-semibold border-0"
                        >
                            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : 'Create Account & Continue'}
                        </Button>
                        <p className="text-xs text-gray-400">
                            Already have an account?{' '}
                            <Link href="/login" className="text-teal-400 hover:text-teal-300 font-medium">
                                Sign in
                            </Link>
                        </p>
                    </CardFooter>
                </form>
            </Card>
            <PublicLinksFooter className="relative z-10 w-full max-w-2xl" />
        </div>
    )
}
