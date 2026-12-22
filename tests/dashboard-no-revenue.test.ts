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

    it('should not query invoices, select cost, or render Revenue card on dashboard page', () => {
        const source = readRepoFile('src/app/(dashboard)/dashboard/page.tsx')
        assert.doesNotMatch(source, /from\(['"]invoices['"]\)/)
        assert.doesNotMatch(source, /\bcost\b/)
        assert.doesNotMatch(source, /RevenueAreaChart|totalRevenue|revenueSparkline|revThisMonth|revLastMonth|formatINR|IndianRupee/)
        assert.match(source, /md:grid-cols-3/)
        assert.doesNotMatch(source, /lg:grid-cols-4/)
    })

    it('should not import RevenueAreaChart, accept invoices, or display rupee costs in DashboardCharts', () => {
        const source = readRepoFile('src/components/dashboard/DashboardCharts.tsx')
        assert.doesNotMatch(source, /RevenueAreaChart|InvoiceData|\binvoices\b/)
        assert.doesNotMatch(source, /₹|\bcost\b/)
        assert.doesNotMatch(source, /lg:grid-cols-7|col-span-3/)
    })

    it('should render three KPI skeleton cards in dashboard loading state', () => {
        const source = readRepoFile('src/app/(dashboard)/loading.tsx')
        assert.match(source, /md:grid-cols-3/)
        assert.match(source, /\[1,\s*2,\s*3\]/)
        assert.doesNotMatch(source, /lg:grid-cols-4|\[1,\s*2,\s*3,\s*4\]/)
    })
})
