import { NextResponse } from 'next/server'
import { APP_BRAND } from '@/lib/brand'

export const dynamic = 'force-dynamic'

type HealthChecks = {
    env: 'ok' | 'missing'
    database: 'ok' | 'unreachable' | 'skipped'
}

function healthResponse(checks: HealthChecks, isHealthy: boolean) {
    return NextResponse.json(
        {
            status: isHealthy ? 'ok' : 'degraded',
            app: APP_BRAND.name,
            timestamp: new Date().toISOString(),
            checks,
        },
        {
            status: isHealthy ? 200 : 503,
            headers: { 'Cache-Control': 'no-store' },
        }
    )
}

export async function GET() {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

    if (!supabaseUrl || !supabaseAnonKey) {
        return healthResponse({ env: 'missing', database: 'skipped' }, false)
    }

    const probeUrl = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/health`
    let databaseOk = false

    try {
        const response = await fetch(probeUrl, {
            headers: { apikey: supabaseAnonKey },
            cache: 'no-store',
            signal: AbortSignal.timeout(2000),
        })
        databaseOk = response.status < 500
        await response.body?.cancel().catch(() => undefined)
    } catch {
        databaseOk = false
    }

    return healthResponse(
        { env: 'ok', database: databaseOk ? 'ok' : 'unreachable' },
        databaseOk
    )
}
