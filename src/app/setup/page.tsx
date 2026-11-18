'use client'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

export default function SetupPage() {
    const [email, setEmail] = useState('riyaz@skincare.in')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [msg, setMsg] = useState('')
    const supabase = createClient()
    const router = useRouter()

    const handleSetup = async () => {
        setLoading(true)
        setMsg('Processing...')

        try {
            // 1. Try to Sign Up
            const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
                email,
                password,
            })

            let userId = signUpData.user?.id

            if (signUpError) {
                if (signUpError.message.toLowerCase().includes('signups not allowed') || signUpError.message.toLowerCase().includes('disabled')) {
                    setMsg('⚠️ ERROR: Email logins/signups are DISABLED in Supabase.\n\nFix in Supabase Dashboard:\n1. Go to Authentication -> Providers -> Email\n2. Turn ON "Enable Email provider"\n3. Inside Email settings, turn OFF "Confirm email"\n4. Click Save and try again.')
                    toast.error('Email provider disabled in Supabase')
                    setLoading(false)
                    return
                }
                setMsg('Signup result: ' + signUpError.message)

                // If user already exists, try to Sign In
                if (signUpError.message.includes('already registered') || signUpError.message.includes('rate limit')) {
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
                setMsg((prev) => prev + '\nNo user ID obtained. Check email for confirmation if required.')
                setLoading(false)
                return
            }

            // Check if active session exists; if not, try signing in
            const { data: sessionData } = await supabase.auth.getSession()
            if (!sessionData.session) {
                const { error: signInError } = await supabase.auth.signInWithPassword({
                    email,
                    password,
                })
                if (signInError) {
                    if (signInError.message.toLowerCase().includes('email not confirmed')) {
                        setMsg((prev) => prev + '\n\n⚠️ EMAIL NOT CONFIRMED:\nSupabase requires email confirmation.\nBecause "' + email + '" is a dummy address, you cannot receive the verification email.\n\nSolutions:\n1. Enter your REAL email above so you can click the confirmation email, OR\n2. In your Supabase Dashboard: Go to Authentication -> Providers -> Email -> toggle OFF "Confirm email".')
                        toast.error('Email not confirmed in Supabase')
                        setLoading(false)
                        return
                    }
                    setMsg((prev) => prev + '\nLogin check: ' + signInError.message)
                    setLoading(false)
                    return
                }
            }

            // 2. Create Doctor Profile
            setMsg((prev) => prev + '\nCreating doctor profile...')
            const { error: dbError } = await supabase.from('doctors').upsert({
                id: userId,
                email,
                full_name: 'Dr. Riyaz',
                specialization: 'Dermatologist',
                clinic_name: 'SkinCare Clinic',
                clinic_address: '123 Skin St',
            })

            if (dbError) {
                setMsg((prev) => prev + '\nProfile Error: ' + dbError.message)
            } else {
                setMsg((prev) => prev + '\nSuccess! Redirecting to dashboard...')
                toast.success("Account setup complete")
                setTimeout(() => router.push('/dashboard'), 1500)
            }

        } catch (e: unknown) {
            const errorMsg = e instanceof Error ? e.message : 'Unknown error'
            setMsg('Error: ' + errorMsg)
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-screen bg-black text-white p-8 flex flex-col items-center justify-center gap-4">
            <div className="w-full max-w-md space-y-4">
                <h1 className="text-2xl font-bold">Setup Admin Account</h1>
                <div className="space-y-2">
                    <label className="text-sm">Email</label>
                    <Input
                        className="text-black bg-white"
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        placeholder="Email"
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
                    {loading ? 'Processing...' : 'Create Account & Login'}
                </Button>
                <pre className="mt-4 p-4 bg-gray-900 rounded text-xs whitespace-pre-wrap border border-gray-800">
                    {msg}
                </pre>
            </div>
        </div>
    )
}
