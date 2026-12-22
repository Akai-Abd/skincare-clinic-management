import { NextResponse } from 'next/server'
import { APP_BRAND } from '@/lib/brand'

export async function GET() {
    const supabaseConfigured = Boolean(
        process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    )

    return NextResponse.json(
        {
            status: supabaseConfigured ? 'ok' : 'degraded',
            app: APP_BRAND.name,
            timestamp: new Date().toISOString(),
        },
        { status: supabaseConfigured ? 200 : 503 }
    )
}
