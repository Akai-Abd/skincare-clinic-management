import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
    buildDueReminderBatch,
    noopReminderDispatcher,
} from '../src/lib/notifications/reminder-dispatcher.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

describe('Task 3: noopReminderDispatcher mode and sentRecallIds contract', () => {
    it('should report mode noop and empty sentRecallIds without dispatching', async () => {
        const batch = buildDueReminderBatch(
            [{ id: 'r-1', clinic_id: 'c-1', due_date: '2026-12-23', status: 'pending', reminded_at: null }],
            [],
            '2026-12-23T03:00:00.000Z',
        )
        assert.equal(noopReminderDispatcher.mode, 'noop')
        assert.deepEqual(await noopReminderDispatcher.dispatch(batch), {
            dispatched: 0,
            mode: 'noop',
            sentRecallIds: [],
        })
    })
})

describe('Task 3: /api/cron/reminders drift persistence and no-op safety', () => {
    it('should dispatch before marking and never suppress unsent recalls or expiry alerts in noop mode', () => {
        const route = read('src/app/api/cron/reminders/route.ts')

        // Must invoke dispatcher before marking follow_up_recalls as reminded
        const dispatchIdx = route.indexOf('await noopReminderDispatcher.dispatch(')
        const recallUpdateIdx = route.indexOf(".from('follow_up_recalls')\n                    .update({")
        assert.ok(dispatchIdx > -1, 'Expected noopReminderDispatcher.dispatch call in route.ts')
        assert.ok(recallUpdateIdx > -1, 'Expected follow_up_recalls update in route.ts')
        assert.ok(dispatchIdx < recallUpdateIdx, 'Expected dispatch to run before marking follow_up_recalls')

        // Must gate recall updates strictly on live mode + sentRecallIds
        assert.match(route, /dispatchResult\.mode\s*===\s*'live'/)
        assert.match(route, /sentRecallIds/)
        assert.match(route, /batch\.recallIds\.filter\(\s*id\s*=>\s*sentSet\.has\(id\)\s*\)/)
        assert.match(route, /chunkIds\(recallIdsToMark,\s*UPDATE_CHUNK_SIZE\)/)

        // Must gate subscription last_reminded_bucket updates on live mode
        assert.match(
            route,
            /else\s+if\s*\(\s*dispatchResult\.mode\s*===\s*'live'\s*\)\s*\{[\s\S]*last_reminded_bucket/,
        )

        // Must report mode, pendingRecalls, and pendingExpiryAlerts in response and metrics
        assert.match(route, /mode:\s*dispatchResult\.mode/)
        assert.match(route, /pendingRecalls/)
        assert.match(route, /pendingExpiryAlerts/)
        assert.match(route, /driftedTransitions/)
    })

    it('should call transition_drifted_subscriptions RPC and degrade gracefully when RPC is missing', () => {
        const route = read('src/app/api/cron/reminders/route.ts')

        assert.match(route, /\.rpc\(\s*'transition_drifted_subscriptions'/)
        assert.match(route, /p_now:\s*nowIso/)
        assert.match(route, /p_grace_days:\s*graceDays/)
        assert.match(route, /isMissingRpcError/)
        assert.match(route, /isMissingRelationError/)
        assert.match(route, /cron_drift_transition_rpc_missing/)
        assert.match(route, /cron_drift_transition_rpc_failed/)

        // Drift transition must happen before counting remaining drifted rows
        const transitionIdx = route.indexOf('transitionDriftedSubscriptions(supabase, nowIso, GRACE_PERIOD_DAYS)')
        const countIdx = route.indexOf('countDriftedSubscriptions(supabase, nowIso, sevenDaysAgoIso)')
        assert.ok(transitionIdx > -1, 'Expected transitionDriftedSubscriptions call')
        assert.ok(countIdx > -1, 'Expected countDriftedSubscriptions call')
        assert.ok(transitionIdx < countIdx, 'Expected drift transition before drift count')
    })

    it('should keep cron route free of PHI and raw error messages', () => {
        const route = read('src/app/api/cron/reminders/route.ts')
        assert.doesNotMatch(route, /full_name/)
        assert.doesNotMatch(route, /\bphone\b/)
        assert.doesNotMatch(route, /\bemail\b/)
        assert.doesNotMatch(route, /\.message\b/)
        assert.doesNotMatch(route, /NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY/)
    })
})

describe('Task 3: migration 20261250_subscription_drift_transition_rpc.sql', () => {
    it('should define service_role-only idempotent transition_drifted_subscriptions RPC', () => {
        const sql = read('supabase/migrations/20261250_subscription_drift_transition_rpc.sql')

        assert.match(
            sql,
            /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.transition_drifted_subscriptions\(\s*p_now\s+TIMESTAMPTZ\s+DEFAULT\s+now\(\),\s*p_grace_days\s+INTEGER\s+DEFAULT\s+7\s*\)\s+RETURNS\s+JSONB/i,
        )
        assert.match(sql, /SECURITY\s+DEFINER/i)
        assert.match(sql, /SET\s+search_path\s*=\s*public/i)
        assert.match(
            sql,
            /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.transition_drifted_subscriptions\(TIMESTAMPTZ,\s*INTEGER\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated;/i,
        )
        assert.match(
            sql,
            /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.transition_drifted_subscriptions\(TIMESTAMPTZ,\s*INTEGER\)\s+TO\s+service_role;/i,
        )

        // Reject negative grace days to avoid expiring active rows
        assert.match(sql, /v_grace_days\s*<\s*0/i)
        assert.match(sql, /make_interval\(days\s*=>\s*v_grace_days\)/i)

        // Transition active/trial within grace window -> grace_read_only
        assert.match(
            sql,
            /SET\s+status\s*=\s*'grace_read_only'[\s\S]*?WHERE\s+status\s+IN\s*\('active',\s*'trial'\)[\s\S]*?expires_at\s*<=\s*v_now[\s\S]*?expires_at\s*>=\s*v_grace_cutoff/i,
        )
        // Transition rows past grace window -> expired (never touching suspended or already expired)
        assert.match(
            sql,
            /SET\s+status\s*=\s*'expired'[\s\S]*?WHERE\s+status\s+IN\s*\('active',\s*'trial',\s*'grace_read_only'\)[\s\S]*?expires_at\s*<\s*v_grace_cutoff/i,
        )
        assert.doesNotMatch(sql, /'suspended'/)
        assert.match(sql, /jsonb_build_object\(\s*'to_grace',\s*v_to_grace,\s*'to_expired',\s*v_to_expired\s*\)/i)
        assert.doesNotMatch(sql, /approve_subscription_order_atomic/i)
    })

    it('should include privilege and idempotency assertions in tests/db-security-integration.sql', () => {
        const dbTest = read('tests/db-security-integration.sql')
        assert.match(dbTest, /has_function_privilege\('anon',\s*'public\.transition_drifted_subscriptions/)
        assert.match(dbTest, /has_function_privilege\('authenticated',\s*'public\.transition_drifted_subscriptions/)
        assert.match(dbTest, /has_function_privilege\('service_role',\s*'public\.transition_drifted_subscriptions/)
        assert.match(dbTest, /transition_drifted_subscriptions\(/)
        assert.match(dbTest, /grace_read_only/)
        assert.match(dbTest, /suspended/)
    })
})
