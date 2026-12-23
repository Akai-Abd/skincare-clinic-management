import type { Instrumentation } from 'next'
import { parseValidSentryDsn } from '@/lib/observability/sentry-dsn'

function hasSentryDsn(): boolean {
    return Boolean(parseValidSentryDsn(process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN))
}

export async function register() {
    if (process.env.NEXT_RUNTIME === 'nodejs' && hasSentryDsn()) {
        await import('../sentry.server.config')
    }
}

export const onRequestError: Instrumentation.onRequestError = async (
    error,
    request,
    context
) => {
    if (!hasSentryDsn()) return
    const { captureRequestError } = await import('@sentry/nextjs')
    captureRequestError(error, request, context)
}
