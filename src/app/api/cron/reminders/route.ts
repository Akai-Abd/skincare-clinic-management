import { NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isMissingRelationError, isMissingRpcError } from '@/lib/auth/admin-query-helpers'
import { GRACE_PERIOD_DAYS } from '@/lib/licensing/subscription-policy'
import {
    buildDueReminderBatch,
    chunkIds,
    findExpiringSubscriptions,
    noopReminderDispatcher,
    verifyCronBearerToken,
    type SubscriptionReminderBucket,
} from '@/lib/notifications/reminder-dispatcher'

export const dynamic = 'force-dynamic'

const MAX_ROWS_PER_RUN = 500
const UPDATE_CHUNK_SIZE = 50
const MS_PER_DAY = 86_400_000
const CRON_JOB_NAME = 'reminders'

interface DriftedTransitionResult {
    toGrace: number
    toExpired: number
}

interface DriftedTransitionOutcome {
    transitions: DriftedTransitionResult | null
    failed: boolean
}

type CronMetricValue = number | string | boolean | null | DriftedTransitionResult

async function recordCronRun(
    supabase: SupabaseClient,
    params: {
        status: 'ok' | 'partial_error' | 'error'
        startedAt: string
        startedMs: number
        metrics: Record<string, CronMetricValue>
        errorSummary: string | null
    },
): Promise<void> {
    try {
        const finishedMs = Date.now()
        const { error } = await supabase.from('cron_runs').insert({
            job_name: CRON_JOB_NAME,
            status: params.status,
            started_at: params.startedAt,
            finished_at: new Date(finishedMs).toISOString(),
            duration_ms: Math.max(0, finishedMs - params.startedMs),
            metrics: params.metrics,
            error_summary: params.errorSummary,
        })
        if (error && !isMissingRelationError(error)) {
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'cron_runs_insert_failed',
                    code: error.code ?? null,
                }),
            )
        }
    } catch {
        // Best-effort observability: never fail the cron job if cron_runs cannot be written.
    }
}

async function transitionDriftedSubscriptions(
    supabase: SupabaseClient,
    nowIso: string,
    graceDays: number,
): Promise<DriftedTransitionOutcome> {
    try {
        const { data, error } = await supabase.rpc('transition_drifted_subscriptions', {
            p_now: nowIso,
            p_grace_days: graceDays,
        })
        if (error) {
            if (isMissingRpcError(error) || isMissingRelationError(error)) {
                console.warn(
                    JSON.stringify({
                        level: 'warn',
                        event: 'cron_drift_transition_rpc_missing',
                        code: error.code ?? null,
                    }),
                )
                return { transitions: null, failed: false }
            }
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'cron_drift_transition_rpc_failed',
                    code: error.code ?? null,
                }),
            )
            return { transitions: null, failed: true }
        }

        const record =
            data && typeof data === 'object' && !Array.isArray(data)
                ? (data as Record<string, unknown>)
                : {}
        const toGrace =
            typeof record.to_grace === 'number' && Number.isFinite(record.to_grace)
                ? record.to_grace
                : 0
        const toExpired =
            typeof record.to_expired === 'number' && Number.isFinite(record.to_expired)
                ? record.to_expired
                : 0
        return { transitions: { toGrace, toExpired }, failed: false }
    } catch {
        console.error(
            JSON.stringify({
                level: 'error',
                event: 'cron_drift_transition_rpc_exception',
            }),
        )
        return { transitions: null, failed: true }
    }
}

async function countDriftedSubscriptions(
    supabase: SupabaseClient,
    nowIso: string,
    sevenDaysAgoIso: string,
): Promise<number | null> {
    try {
        const [pastDueRes, pastGraceRes] = await Promise.all([
            supabase
                .from('clinic_subscriptions')
                .select('id', { count: 'exact', head: true })
                .in('status', ['active', 'trial'])
                .lte('expires_at', nowIso),
            supabase
                .from('clinic_subscriptions')
                .select('id', { count: 'exact', head: true })
                .eq('status', 'grace_read_only')
                .lt('expires_at', sevenDaysAgoIso),
        ])
        if (pastDueRes.error || pastGraceRes.error) {
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'cron_drifted_subscriptions_count_failed',
                    pastDueCode: pastDueRes.error?.code ?? null,
                    pastGraceCode: pastGraceRes.error?.code ?? null,
                }),
            )
            return null
        }
        return (pastDueRes.count ?? 0) + (pastGraceRes.count ?? 0)
    } catch {
        console.error(
            JSON.stringify({
                level: 'error',
                event: 'cron_drifted_subscriptions_count_exception',
            }),
        )
        return null
    }
}

export async function POST(request: Request) {
    const auth = verifyCronBearerToken(
        request.headers.get('authorization'),
        process.env.CRON_SECRET
    )
    if (!auth.ok) {
        return NextResponse.json(
            { ok: false, error: auth.status === 503 ? 'Cron service unavailable' : 'Unauthorized' },
            { status: auth.status }
        )
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl?.trim() || !serviceRoleKey?.trim()) {
        return NextResponse.json(
            { ok: false, error: 'Cron service unavailable' },
            { status: 503 }
        )
    }

    const startedMs = Date.now()
    const nowIso = new Date(startedMs).toISOString()
    const nowMs = Date.parse(nowIso)
    const sevenDaysLaterIso = new Date(nowMs + GRACE_PERIOD_DAYS * MS_PER_DAY).toISOString()
    const sevenDaysAgoIso = new Date(nowMs - GRACE_PERIOD_DAYS * MS_PER_DAY).toISOString()
    const todayUtc = nowIso.slice(0, 10)
    const tomorrowUtc = new Date(Date.parse(`${todayUtc}T00:00:00.000Z`) + MS_PER_DAY)
        .toISOString()
        .slice(0, 10)

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
        },
    })

    try {
        const [
            { data: recallRows, error: recallsError },
            { data: appointmentRows, error: appointmentsError },
            { data: subscriptionRows, error: subscriptionsError },
            driftTransition,
        ] = await Promise.all([
            supabase
                .from('follow_up_recalls')
                .select('id, clinic_id, due_date, status, reminded_at')
                .eq('status', 'pending')
                .lte('due_date', todayUtc)
                .order('due_date', { ascending: true })
                .order('id', { ascending: true })
                .limit(MAX_ROWS_PER_RUN),
            supabase
                .from('appointments')
                .select('id, clinic_id, appointment_date, status')
                .gte('appointment_date', todayUtc)
                .lte('appointment_date', tomorrowUtc)
                .neq('status', 'cancelled')
                .neq('status', 'no-show')
                .neq('status', 'completed')
                .order('appointment_date', { ascending: true })
                .order('id', { ascending: true })
                .limit(MAX_ROWS_PER_RUN),
            supabase
                .from('clinic_subscriptions')
                .select('id, status, expires_at, last_reminded_bucket')
                .in('status', ['active', 'trial'])
                .not('expires_at', 'is', null)
                .gt('expires_at', nowIso)
                .lte('expires_at', sevenDaysLaterIso)
                .order('expires_at', { ascending: true })
                .limit(MAX_ROWS_PER_RUN),
            transitionDriftedSubscriptions(supabase, nowIso, GRACE_PERIOD_DAYS),
        ])

        const driftedTransitions = driftTransition.transitions
        const driftedSubscriptionsCount = await countDriftedSubscriptions(supabase, nowIso, sevenDaysAgoIso)

        if (recallsError || appointmentsError) {
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'cron_reminders_query_failed',
                    date: todayUtc,
                    recallsCode: recallsError?.code ?? null,
                    appointmentsCode: appointmentsError?.code ?? null,
                })
            )
            await recordCronRun(supabase, {
                status: 'error',
                startedAt: nowIso,
                startedMs,
                metrics: {
                    date: todayUtc,
                    driftedSubscriptionsCount,
                    driftedTransitions,
                },
                errorSummary: 'reminders_query_failed',
            })
            return NextResponse.json(
                { ok: false, error: 'Failed to load due reminders' },
                { status: 500 }
            )
        }

        const batch = buildDueReminderBatch(recallRows, appointmentRows, nowIso)
        const dispatchResult = await noopReminderDispatcher.dispatch(batch)
        const { dispatched } = dispatchResult
        const pendingRecalls = batch.recallIds.length
        const appointmentsFound = batch.appointmentIds.length

        // Only mark recalls as reminded when a live dispatcher actually sent them.
        const claimedRecallIds = new Set<string>()
        let failedChunks = 0
        const sentSet = new Set(dispatchResult.sentRecallIds)
        const recallIdsToMark =
            dispatchResult.mode === 'live'
                ? batch.recallIds.filter(id => sentSet.has(id))
                : []
        if (recallIdsToMark.length > 0) {
            const startOfUtcDay = `${todayUtc}T00:00:00.000Z`
            for (const idChunk of chunkIds(recallIdsToMark, UPDATE_CHUNK_SIZE)) {
                const { data: updatedRecalls, error: updateError } = await supabase
                    .from('follow_up_recalls')
                    .update({
                        status: 'reminded',
                        reminded_at: nowIso,
                    })
                    .in('id', idChunk)
                    .eq('status', 'pending')
                    .or(`reminded_at.is.null,reminded_at.lt.${startOfUtcDay}`)
                    .select('id')

                if (updateError) {
                    failedChunks += 1
                    console.error(
                        JSON.stringify({
                            level: 'error',
                            event: 'cron_reminders_update_failed',
                            date: todayUtc,
                            code: updateError.code ?? null,
                        })
                    )
                    continue
                }

                for (const row of updatedRecalls ?? []) {
                    claimedRecallIds.add(row.id)
                }
            }
        }

        const recallsMarked = claimedRecallIds.size
        const expiringMatches = subscriptionsError
            ? []
            : findExpiringSubscriptions(subscriptionRows, nowIso)
        const pendingExpiryAlerts = expiringMatches.length

        let expiringSubscriptionsFound = 0
        let subUpdateFailedChunks = 0
        if (subscriptionsError) {
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'cron_subscription_expiry_query_failed',
                    date: todayUtc,
                    code: subscriptionsError.code ?? null,
                })
            )
        } else if (dispatchResult.mode === 'live') {
            const bucketGroups = new Map<SubscriptionReminderBucket, string[]>()
            for (const match of expiringMatches) {
                const existing = bucketGroups.get(match.bucket) ?? []
                existing.push(match.id)
                bucketGroups.set(match.bucket, existing)
            }

            for (const bucket of [7, 3, 1] as const) {
                const ids = bucketGroups.get(bucket)
                if (!ids || ids.length === 0) continue

                const bucketStartIso = new Date(nowMs + (bucket - 1) * MS_PER_DAY).toISOString()
                const bucketEndIso = new Date(nowMs + bucket * MS_PER_DAY).toISOString()

                for (const idChunk of chunkIds(ids, UPDATE_CHUNK_SIZE)) {
                    const { data: updatedSubs, error: subUpdateError } = await supabase
                        .from('clinic_subscriptions')
                        .update({
                            last_reminded_bucket: bucket,
                            last_reminded_at: nowIso,
                        })
                        .in('id', idChunk)
                        .in('status', ['active', 'trial'])
                        .gt('expires_at', bucketStartIso)
                        .lte('expires_at', bucketEndIso)
                        .or(`last_reminded_bucket.is.null,last_reminded_bucket.neq.${bucket}`)
                        .select('id')

                    if (subUpdateError) {
                        subUpdateFailedChunks += 1
                        console.error(
                            JSON.stringify({
                                level: 'error',
                                event: 'cron_subscription_expiry_update_failed',
                                date: todayUtc,
                                bucket,
                                code: subUpdateError.code ?? null,
                            })
                        )
                        continue
                    }

                    expiringSubscriptionsFound += updatedSubs?.length ?? 0
                }
            }
        }

        const runMetrics = {
            date: todayUtc,
            mode: dispatchResult.mode,
            pendingRecalls,
            pendingExpiryAlerts,
            recallsMarked,
            appointmentsFound,
            dispatched,
            expiringSubscriptionsFound,
            driftedSubscriptionsCount,
            driftedTransitions,
            failedChunks,
            subUpdateFailedChunks,
        }

        if (failedChunks > 0) {
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'cron_reminders_completed_with_errors',
                    ...runMetrics,
                })
            )
            await recordCronRun(supabase, {
                status: 'partial_error',
                startedAt: nowIso,
                startedMs,
                metrics: runMetrics,
                errorSummary: 'recall_update_failed',
            })
            return NextResponse.json(
                { ok: false, error: 'Failed to mark reminders' },
                { status: 500 }
            )
        }

        const partialError = Boolean(subscriptionsError) || subUpdateFailedChunks > 0 || driftTransition.failed
        await recordCronRun(supabase, {
            status: partialError ? 'partial_error' : 'ok',
            startedAt: nowIso,
            startedMs,
            metrics: runMetrics,
            errorSummary: subscriptionsError
                ? 'subscription_expiry_query_failed'
                : subUpdateFailedChunks > 0
                    ? 'subscription_expiry_update_failed'
                    : driftTransition.failed
                        ? 'drift_transition_failed'
                        : null,
        })

        console.info(
            JSON.stringify({
                level: 'info',
                event: 'cron_reminders_completed',
                ...runMetrics,
            })
        )

        return NextResponse.json({
            ok: true,
            mode: dispatchResult.mode,
            pendingRecalls,
            pendingExpiryAlerts,
            recallsMarked,
            appointmentsFound,
            dispatched,
            expiringSubscriptionsFound,
            driftedSubscriptionsCount,
            driftedTransitions,
            date: todayUtc,
        })
    } catch {
        console.error(
            JSON.stringify({
                level: 'error',
                event: 'cron_reminders_exception',
                date: todayUtc,
            })
        )
        await recordCronRun(supabase, {
            status: 'error',
            startedAt: nowIso,
            startedMs,
            metrics: { date: todayUtc },
            errorSummary: 'cron_reminders_exception',
        })
        return NextResponse.json(
            { ok: false, error: 'Failed to process reminders' },
            { status: 500 }
        )
    }
}

export const GET = POST
