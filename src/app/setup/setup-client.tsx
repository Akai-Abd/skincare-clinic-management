'use client'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

export function SetupClient() {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [msg, setMsg] = useState('')
    const supabase = createClient()
    const router = useRouter()

    const handleSetup = async () => {
        setLoading(true)
        setMsg('Processing...')

        try {
            const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
                email,
                password,
            })

            let userId = signUpData.user?.id

            if (signUpError) {
                if (signUpError.message.toLowerCase().includes('signups not allowed') || signUpError.message.toLowerCase().includes('disabled')) {
                    setMsg('Email logins/signups are disabled in Supabase. Enable the Email provider in Supabase Authentication settings while keeping email confirmation turned ON.')
                    toast.error('Email provider disabled in Supabase')
                    setLoading(false)
                    return
                }
                setMsg('Signup result: ' + signUpError.message)

                if (signUpError.message.includes('already registered')) {
                    setMsg((prev) => prev + '\nAttempting login...')
                    const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
                        email,
                        password,
                    })

                    if (signInError) {
                        setMsg((prev) => prev + '\nLogin failed: ' + signInError.message)
                        setLoading(false)
                        return
                    }

                    if (signInData.user) {
                        userId = signInData.user.id
                        setMsg((prev) => prev + '\nLogged in successfully.')
                    }
                } else {
                    setLoading(false)
                    return
                }
            }

            if (!userId) {
                setMsg((prev) => prev + '\nNo user ID obtained. Please confirm your email address and try again.')
                setLoading(false)
                return
            }

            const { data: sessionData } = await supabase.auth.getSession()
            if (!sessionData.session) {
                const { error: signInError } = await supabase.auth.signInWithPassword({
                    email,
                    password,
                })
                if (signInError) {
                    if (signInError.message.toLowerCase().includes('email not confirmed')) {
                        setMsg((prev) => prev + '\n\nEmail not confirmed yet. Use a real email address and click the verification link in your inbox before signing in.')
                        toast.error('Please verify your email address')
                        setLoading(false)
                        return
                    }
                    setMsg((prev) => prev + '\nLogin check: ' + signInError.message)
                    setLoading(false)
                    return
                }
            }

            setMsg((prev) => prev + '\nSuccess! Redirecting to hospital onboarding...')
            toast.success('Account ready — complete hospital onboarding')
            setTimeout(() => router.push('/onboarding'), 1200)
        } catch (e: unknown) {
            const errorMsg = e instanceof Error ? e.message : 'Unknown error'
            setMsg('Error: ' + errorMsg)
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-dvh bg-black text-white px-4 py-8 flex flex-col items-center justify-center gap-4">
            <div className="w-full max-w-md space-y-4">
                <h1 className="text-2xl font-bold">Setup Account</h1>
                <div className="space-y-2">
                    <label className="text-sm">Email</label>
                    <Input
                        className="text-black bg-white"
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        placeholder="you@hospital.com"
                    />
                </div>
                <div className="space-y-2">
                    <label className="text-sm">Password</label>
                    <Input
                        className="text-black bg-white"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="Password"
                        type="password"
                    />
                </div>
                <Button onClick={handleSetup} disabled={loading} className="w-full">
                    {loading ? 'Processing...' : 'Create Account & Continue'}
                </Button>
                <pre className="mt-4 p-4 bg-gray-900 rounded text-xs whitespace-pre-wrap border border-gray-800">
                    {msg}
                </pre>
            </div>
        </div>
    )
}
