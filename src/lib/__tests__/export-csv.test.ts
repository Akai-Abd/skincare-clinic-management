import { describe, it, expect } from 'vitest'
import { sanitizeCSVValue, generateCSVContent } from '../export-csv'

describe('CSV Sanitization & Export', () => {
    it('escapes standard strings and quotes properly', () => {
        expect(sanitizeCSVValue('Jane Doe')).toBe('"Jane Doe"')
        expect(sanitizeCSVValue('Dermatology "Special"')).toBe('"Dermatology ""Special"""')
        expect(sanitizeCSVValue(null)).toBe('""')
        expect(sanitizeCSVValue(undefined)).toBe('""')
    })

    it('prevents spreadsheet formula injection on dangerous characters', () => {
        expect(sanitizeCSVValue('=cmd|calc')).toBe("\"'=cmd|calc\"")
        expect(sanitizeCSVValue('+1234567890')).toBe("\"'+1234567890\"")
        expect(sanitizeCSVValue('-500')).toBe("\"'-500\"")
        expect(sanitizeCSVValue('@dangerous')).toBe("\"'@dangerous\"")
    })

    it('generates well-formatted CSV with UTF-8 BOM and headers', () => {
        const headers = [
            { label: 'Patient Name', key: 'name' },
            { label: 'Phone', key: 'phone' },
        ]
        const data = [
            { name: 'Dr. Sarah', phone: '9876543210' },
            { name: '=ALERT', phone: '+919999999999' },
        ]

        const csv = generateCSVContent(headers, data)
        expect(csv.startsWith('\uFEFF')).toBe(true)
        expect(csv).toContain('"Patient Name","Phone"')
        expect(csv).toContain('"Dr. Sarah","9876543210"')
        expect(csv).toContain("\"'=ALERT\",\"'+919999999999\"")
    })
})
