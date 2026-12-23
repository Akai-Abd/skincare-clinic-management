import type { Instrumentation } from 'next'

function hasSentryDsn(): boolean {
    return Boolean(process.env.SENTRY_DSN?.trim() || process.env.NEXT_PUBLIC_SENTRY_DSN?.trim())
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
