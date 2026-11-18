import { describe, it, expect } from 'vitest'
import { calculateInvoiceTotals } from '../billing'

describe('Billing Calculations', () => {
    it('calculates simple subtotal without tax or discount', () => {
        const items = [
            { quantity: 2, unit_price: 500 },
            { quantity: 1, unit_price: 1200 },
        ]
        const totals = calculateInvoiceTotals(items)
        expect(totals.subtotal).toBe(2200)
        expect(totals.discountAmount).toBe(0)
        expect(totals.taxAmount).toBe(0)
        expect(totals.total).toBe(2200)
    })

    it('calculates discount and tax accurately with 2 decimal precision', () => {
        const items = [
            { quantity: 1, unit_price: 1000 },
        ]
        // 10% discount on 1000 = 100 discount, subtotal = 900
        // 18% GST on 900 = 162 tax, total = 1062
        const totals = calculateInvoiceTotals(items, 10, 18)
        expect(totals.subtotal).toBe(1000)
        expect(totals.discountAmount).toBe(100)
        expect(totals.taxAmount).toBe(162)
        expect(totals.total).toBe(1062)
    })

    it('handles empty items or zero prices safely', () => {
        const totals = calculateInvoiceTotals([])
        expect(totals.subtotal).toBe(0)
        expect(totals.total).toBe(0)
    })
})
