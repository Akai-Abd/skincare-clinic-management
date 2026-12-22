import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeCSVValue, generateCSVContent } from '../src/lib/export-csv.ts'
import { sanitizePhoneNumber, buildWhatsAppLink } from '../src/lib/whatsapp.ts'
import { calculateInvoiceTotals } from '../src/lib/billing.ts'

describe('export-csv', () => {
    it('should neutralize CSV formula injection characters', () => {
        assert.equal(sanitizeCSVValue('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`)
        assert.equal(sanitizeCSVValue('+1+1'), `"'+1+1"`)
        assert.equal(sanitizeCSVValue('-cmd'), `"'-cmd"`)
        assert.equal(sanitizeCSVValue('@foo'), `"'@foo"`)
    })

    it('should escape double quotes and include UTF-8 BOM', () => {
        const csv = generateCSVContent([{ label: 'Name', key: 'name' }], [{ name: 'Dr. "A"' }])
        assert.ok(csv.startsWith('\uFEFF'))
        assert.ok(csv.includes('"Dr. ""A"""'))
    })
})

describe('whatsapp', () => {
    it('should prepend 91 to 10-digit Indian numbers', () => {
        assert.equal(sanitizePhoneNumber('98765-43210'), '919876543210')
        assert.equal(sanitizePhoneNumber('+91 98765 43210'), '919876543210')
    })

    it('should return empty string when phone has no digits', () => {
        assert.equal(buildWhatsAppLink('---', 'hi'), '')
    })

    it('should URL-encode reminder messages', () => {
        const url = buildWhatsAppLink('9876543210', 'Hello & welcome!')
        assert.equal(url, 'https://wa.me/919876543210?text=Hello%20%26%20welcome!')
    })
})

describe('billing', () => {
    it('should compute subtotal, discount, tax, and total accurately', () => {
        const totals = calculateInvoiceTotals(
            [{ quantity: 2, unit_price: 500 }, { quantity: 1, unit_price: 200 }],
            10,
            18
        )
        assert.deepEqual(totals, {
            subtotal: 1200,
            discountAmount: 120,
            taxAmount: 194.4,
            total: 1274.4,
        })
    })

    it('should clamp negative discount and tax to zero', () => {
        const totals = calculateInvoiceTotals([{ quantity: 1, unit_price: 100 }], -10, -5)
        assert.deepEqual(totals, {
            subtotal: 100,
            discountAmount: 0,
            taxAmount: 0,
            total: 100,
        })
    })
})
