import * as Sentry from '@sentry/nextjs'
import { sentryBeforeSendPhiScrubber } from '@/lib/observability/phi-scrub'
import { parseValidSentryDsn } from '@/lib/observability/sentry-dsn'

const dsn = parseValidSentryDsn(process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN)

if (dsn) {
    Sentry.init({
        dsn,
        // Sentry v11 replaced sendDefaultPii with dataCollection, where fields default to true.
        dataCollection: {
            userInfo: false,
            cookies: false,
            httpHeaders: false,
            httpBodies: [],
            urlQueryParams: false,
            graphQL: { document: false, variables: false },
            genAI: { inputs: false, outputs: false },
            mcp: { inputs: false, outputs: false },
            databaseQueryData: false,
            queues: false,
            stackFrameVariables: false,
            frameContextLines: 0,
        },
        beforeSend: (event) =>
            sentryBeforeSendPhiScrubber(
                event as unknown as Record<string, unknown>
            ) as unknown as typeof event,
    })
}
