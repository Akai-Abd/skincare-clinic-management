import Link from 'next/link'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { AlertCircle } from 'lucide-react'

export default function AuthCodeErrorPage() {
    return (
        <div className="flex h-screen items-center justify-center bg-black overflow-hidden relative">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-rose-900/30 via-black to-black z-0" />
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,_var(--tw-gradient-stops))] from-blue-900/30 via-black to-black z-0" />

            <Card className="w-full max-w-md border-white/10 bg-black/40 backdrop-blur-xl shadow-2xl relative z-10 text-center">
                <CardHeader className="space-y-3 pb-6">
                    <div className="mx-auto w-12 h-12 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center justify-center text-rose-400">
                        <AlertCircle className="w-6 h-6" />
                    </div>
                    <CardTitle className="text-2xl font-bold text-white">Authentication Link Expired</CardTitle>
                    <CardDescription className="text-gray-400">
                        The verification or password reset link is invalid or has expired. Please sign in or request a new reset link.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                    <p className="text-xs text-muted-foreground">
                        For security reasons, authentication tokens have a short lifespan.
                    </p>
                </CardContent>
                <CardFooter className="flex flex-col gap-2 pt-4">
                    <Button asChild className="w-full bg-gradient-to-r from-teal-400 to-blue-500 text-black font-semibold hover:from-teal-500 hover:to-blue-600">
                        <Link href="/login">Return to Sign In</Link>
                    </Button>
                    <Button asChild variant="ghost" className="w-full text-gray-400 hover:text-white">
                        <Link href="/forgot-password">Request New Reset Link</Link>
                    </Button>
                </CardFooter>
            </Card>
        </div>
    )
}
