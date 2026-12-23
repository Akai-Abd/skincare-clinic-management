import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import {
    buildDueReminderBatch,
    noopReminderDispatcher,
    verifyCronBearerToken,
} from '@/lib/notifications/reminder-dispatcher'

export const dynamic = 'force-dynamic'

const MAX_ROWS_PER_RUN = 500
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

        let claimedRecallIds = new Set<string>()
        if (batch.recallIds.length > 0) {
            const startOfUtcDay = `${todayUtc}T00:00:00.000Z`
            const { data: updatedRecalls, error: updateError } = await supabase
                .from('follow_up_recalls')
                .update({
                    status: 'reminded',
                    reminded_at: nowIso,
                })
                .in('id', batch.recallIds)
                .eq('status', 'pending')
                .or(`reminded_at.is.null,reminded_at.lt.${startOfUtcDay}`)
                .select('id')

            if (updateError) {
                console.error(
                    JSON.stringify({
                        level: 'error',
                        event: 'cron_reminders_update_failed',
                        date: todayUtc,
                        code: updateError.code ?? null,
                    })
                )
                return NextResponse.json(
                    { ok: false, error: 'Failed to mark reminders' },
                    { status: 500 }
                )
            }

            claimedRecallIds = new Set((updatedRecalls ?? []).map(row => row.id))
        }

        const claimedBatch = {
            ...batch,
            recallIds: batch.recallIds.filter(id => claimedRecallIds.has(id)),
            recalls: batch.recalls.filter(recall => claimedRecallIds.has(recall.id)),
        }
        const { dispatched } = await noopReminderDispatcher.dispatch(claimedBatch)
        const recallsMarked = claimedRecallIds.size
        const appointmentsFound = batch.appointmentIds.length

        console.info(
            JSON.stringify({
                level: 'info',
                event: 'cron_reminders_completed',
                date: todayUtc,
                recallsMarked,
                appointmentsFound,
                dispatched,
            })
        )

        return NextResponse.json({
            ok: true,
            recallsMarked,
            appointmentsFound,
            dispatched,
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
