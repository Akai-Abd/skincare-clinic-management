import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { PUBLIC_INFO_PATHS } from '@/lib/public-pages'

function parseOrigin(value: string | undefined): string {
    if (!value) return ''
    try {
        const parsed = new URL(value)
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
        return parsed.origin === 'null' ? '' : parsed.origin
    } catch {
        return ''
    }
}

function buildContentSecurityPolicy(): string {
    const supabaseOrigin = parseOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL)
    const sentryOrigin = parseOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN)
    const isDev = process.env.NODE_ENV !== 'production'
    const scriptSrc = [
        "'self'",
        "'unsafe-inline'",
        ...(isDev ? ["'unsafe-eval'"] : []),
        'https://va.vercel-scripts.com',
        'https://static.cloudflareinsights.com',
    ].join(' ')
    const connectSrc = [
        "'self'",
        'https://*.supabase.co',
        'wss://*.supabase.co',
        ...(supabaseOrigin ? [supabaseOrigin, supabaseOrigin.replace(/^http/, 'ws')] : []),
        ...(sentryOrigin ? [sentryOrigin] : []),
        'https://vitals.vercel-insights.com',
        'https://cloudflareinsights.com',
    ].join(' ')
    return [
        "default-src 'self'",
        `script-src ${scriptSrc}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data: https:",
        `connect-src ${connectSrc}`,
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
    ].join('; ')
}

function applySecurityHeaders(response: NextResponse) {
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('X-Frame-Options', 'DENY')
    response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
    response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    response.headers.set('Content-Security-Policy', buildContentSecurityPolicy())
    if (process.env.NODE_ENV === 'production') {
        response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    }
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
        '/api/cron/reminders',
        '/admin/login',
        ...PUBLIC_INFO_PATHS,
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
    const pathname = request.nextUrl.pathname
    const isPublic =
        pathname === '/' ||
        publicPaths.some(path => pathname === path || pathname.startsWith(`${path}/`))

    // Fail closed if Supabase environment variables are missing
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        if (!isPublic) {
            const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/')
            const loginPath = isAdminPath
                ? `/admin/login?next=${encodeURIComponent(`${pathname}${request.nextUrl.search}`)}`
                : '/login'
            return applySecurityHeaders(NextResponse.redirect(new URL(loginPath, request.url)))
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
        const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/')
        const loginPath = isAdminPath
            ? `/admin/login?next=${encodeURIComponent(`${pathname}${request.nextUrl.search}`)}`
            : '/login'
        return applySecurityHeaders(NextResponse.redirect(new URL(loginPath, request.url)))
    }

    return applySecurityHeaders(response)
}
