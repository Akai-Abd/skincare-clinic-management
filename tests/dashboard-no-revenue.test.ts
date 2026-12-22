import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const rootDir = path.resolve(import.meta.dirname, '..')
const readRepoFile = (relPath: string) =>
    readFileSync(path.join(rootDir, relPath), 'utf8')

describe('dashboard revenue removal', () => {
    it('should remove RevenueAreaChart component file', () => {
        const chartPath = path.join(rootDir, 'src/components/dashboard/RevenueAreaChart.tsx')
        assert.equal(existsSync(chartPath), false, 'RevenueAreaChart.tsx should be deleted')
    })

    it('should not query invoices, select cost, or render Revenue/rupee values on dashboard page', () => {
        const source = readRepoFile('src/app/(dashboard)/dashboard/page.tsx')
        assert.doesNotMatch(source, /from\(\s*['"`]invoices['"`]\s*\)/)
        assert.doesNotMatch(source, /select\(\s*['"`][^'"`]*\bcost\b/)
        assert.doesNotMatch(source, /select\(\s*['"`]\*['"`]\s*\)/, 'avoid wildcard select on financial tables')
        assert.doesNotMatch(source, /RevenueAreaChart|totalRevenue|revenueSparkline|revThisMonth|revLastMonth|formatINR|IndianRupee|₹/)
    })

    it('should not import RevenueAreaChart, accept invoices, or display rupee costs in DashboardCharts', () => {
        const source = readRepoFile('src/components/dashboard/DashboardCharts.tsx')
        assert.doesNotMatch(source, /RevenueAreaChart|InvoiceData|\binvoices\b/)
        assert.doesNotMatch(source, /₹|\bcost\b/)
        assert.doesNotMatch(source, /lg:grid-cols-7|col-span-3/)
    })

    it('should not select or display treatment cost in header notifications', () => {
        const source = readRepoFile('src/components/app/NotificationDropdown.tsx')
        assert.doesNotMatch(source, /\bcost\b/)
        assert.doesNotMatch(source, /₹/)
    })

    it('should avoid hard 18-char truncation and fixed w-24 bar in full-width TopTreatmentsChart', () => {
        const source = readRepoFile('src/components/dashboard/TopTreatmentsChart.tsx')
        assert.doesNotMatch(source, /invoices|\bcost\b|₹/)
        assert.doesNotMatch(source, /name\.length\s*>\s*18/)
        assert.doesNotMatch(source, /\bw-24\b/)
    })

    it('should match 3-column KPI skeleton grid in dashboard loading state', () => {
        const source = readRepoFile('src/app/(dashboard)/loading.tsx')
        assert.match(source, /md:grid-cols-3/)
        assert.doesNotMatch(source, /lg:grid-cols-4/)
    })
})
