import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

function applySecurityHeaders(response: NextResponse) {
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('X-Frame-Options', 'DENY')
    response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
    response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    return response
}

function getPublicPaths() {
    const paths = [
        '/login',
        '/signup',
        '/auth',
        '/forgot-password',
        '/update-password',
        '/invite',
        '/book',
        '/consent',
        '/rx/verify',
        '/portal',
        '/api/health',
    ]
    if (process.env.NODE_ENV !== 'production' || process.env.ALLOW_PUBLIC_SETUP === 'true') {
        paths.push('/setup')
    }
    return paths
}

export async function updateSession(request: NextRequest) {
    let response = NextResponse.next({
        request: {
            headers: request.headers,
        },
    })

    const publicPaths = getPublicPaths()
    const isPublic = publicPaths.some(path => request.nextUrl.pathname.startsWith(path))

    // Fail closed if Supabase environment variables are missing
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        if (!isPublic) {
            return applySecurityHeaders(NextResponse.redirect(new URL('/login', request.url)))
        }
        return applySecurityHeaders(response)
    }

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll()
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value }) =>
                        request.cookies.set(name, value)
                    )
                    response = NextResponse.next({
                        request: {
                            headers: request.headers,
                        },
                    })
                    cookiesToSet.forEach(({ name, value, options }) =>
                        response.cookies.set(name, value, options)
                    )
                },
            },
        }
    )

    const user = await supabase.auth.getUser()

    if (!isPublic && !user.data.user) {
        return applySecurityHeaders(NextResponse.redirect(new URL('/login', request.url)))
    }

    return applySecurityHeaders(response)
}
