import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { getDefaultRouteForRole } from '@/lib/auth/permissions'

function getSafeNextPath(rawNext: string | null): string | null {
    if (!rawNext || !rawNext.startsWith('/') || rawNext.startsWith('//') || rawNext.includes('\\')) {
        return null
    }
    return rawNext
}

export async function GET(request: Request) {
    const { searchParams, origin } = new URL(request.url)
    const code = searchParams.get('code')
    const explicitNext = getSafeNextPath(searchParams.get('next'))

    if (code) {
        const supabase = await createClient()
        const { error } = await supabase.auth.exchangeCodeForSession(code)
        if (!error) {
            if (explicitNext) {
                return NextResponse.redirect(`${origin}${explicitNext}`)
            }
            const ctx = await getActiveClinicContext()
            const target = ctx ? getDefaultRouteForRole(ctx.role) : '/onboarding'
            return NextResponse.redirect(`${origin}${target}`)
        }
    }

    // return the user to an error page with instructions
    return NextResponse.redirect(`${origin}/auth/auth-code-error`)
}
