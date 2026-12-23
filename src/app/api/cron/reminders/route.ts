import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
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

    const nowIso = new Date().toISOString()
    const nowMs = Date.parse(nowIso)
    const sevenDaysLaterIso = new Date(nowMs + 7 * MS_PER_DAY).toISOString()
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
        ] = await Promise.all([
            supabase
                .from('follow_up_recalls')
                .select('id, clinic_id, due_date, status, reminded_at')
                .eq('status', 'pending')
                .lte('due_date', todayUtc)
                .limit(MAX_ROWS_PER_RUN),
            supabase
                .from('appointments')
                .select('id, clinic_id, appointment_date, status')
                .gte('appointment_date', todayUtc)
                .lte('appointment_date', tomorrowUtc)
                .neq('status', 'cancelled')
                .neq('status', 'no-show')
                .neq('status', 'completed')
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
        ])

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
            return NextResponse.json(
                { ok: false, error: 'Failed to load due reminders' },
                { status: 500 }
            )
        }

        const batch = buildDueReminderBatch(recallRows, appointmentRows, nowIso)

        const claimedRecallIds = new Set<string>()
        let failedChunks = 0
        if (batch.recallIds.length > 0) {
            const startOfUtcDay = `${todayUtc}T00:00:00.000Z`
            for (const idChunk of chunkIds(batch.recallIds, UPDATE_CHUNK_SIZE)) {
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

        const claimedBatch = {
            ...batch,
            recallIds: batch.recallIds.filter(id => claimedRecallIds.has(id)),
            recalls: batch.recalls.filter(recall => claimedRecallIds.has(recall.id)),
        }
        const { dispatched } = await noopReminderDispatcher.dispatch(claimedBatch)
        const recallsMarked = claimedRecallIds.size
        const appointmentsFound = batch.appointmentIds.length

        let expiringSubscriptionsFound = 0
        if (subscriptionsError) {
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'cron_subscription_expiry_query_failed',
                    date: todayUtc,
                    code: subscriptionsError.code ?? null,
                })
            )
        } else {
            const expiringMatches = findExpiringSubscriptions(subscriptionRows, nowIso)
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

        if (failedChunks > 0) {
            console.error(
                JSON.stringify({
                    level: 'error',
                    event: 'cron_reminders_completed_with_errors',
                    date: todayUtc,
                    recallsMarked,
                    failedChunks,
                    appointmentsFound,
                    dispatched,
                    expiringSubscriptionsFound,
                })
            )
            return NextResponse.json(
                { ok: false, error: 'Failed to mark reminders' },
                { status: 500 }
            )
        }

        console.info(
            JSON.stringify({
                level: 'info',
                event: 'cron_reminders_completed',
                date: todayUtc,
                recallsMarked,
                appointmentsFound,
                dispatched,
                expiringSubscriptionsFound,
            })
        )

        return NextResponse.json({
            ok: true,
            recallsMarked,
            appointmentsFound,
            dispatched,
            expiringSubscriptionsFound,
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
        return NextResponse.json(
            { ok: false, error: 'Failed to process reminders' },
            { status: 500 }
        )
    }
}

export const GET = POST
