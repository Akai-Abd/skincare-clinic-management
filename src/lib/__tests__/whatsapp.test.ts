import { describe, it, expect } from 'vitest'
import {
    sanitizePhoneNumber,
    buildWhatsAppLink,
    getAppointmentReminderMessage,
    getPostCareMessage,
} from '../whatsapp'

describe('WhatsApp Deep Linking & Messaging', () => {
    it('sanitizes various phone number formats and prepends country code for 10-digit numbers', () => {
        expect(sanitizePhoneNumber('9876543210')).toBe('919876543210')
        expect(sanitizePhoneNumber('+91 98765 43210')).toBe('919876543210')
        expect(sanitizePhoneNumber('098765-43210')).toBe('09876543210')
        expect(sanitizePhoneNumber('(123) 456-7890')).toBe('911234567890')
    })

    it('builds valid wa.me URLs with encoded query parameters', () => {
        const link = buildWhatsAppLink('9876543210', 'Hello Doctor!')
        expect(link).toBe('https://wa.me/919876543210?text=Hello%20Doctor!')
    })

    it('returns empty string if phone number is empty or invalid', () => {
        expect(buildWhatsAppLink('', 'Hello')).toBe('')
        expect(buildWhatsAppLink('---', 'Hello')).toBe('')
    })

    it('constructs friendly appointment reminder text', () => {
        const text = getAppointmentReminderMessage({
            patientName: 'Aarav Patel',
            clinicName: 'SkinCare Clinic',
            date: '2026-11-20',
            time: '10:30 AM',
            type: 'HydraFacial',
        })
        expect(text).toContain('Aarav Patel')
        expect(text).toContain('HydraFacial')
        expect(text).toContain('2026-11-20')
        expect(text).toContain('10:30 AM')
    })

    it('constructs post-care advice text', () => {
        const text = getPostCareMessage({
            patientName: 'Priya',
            treatmentName: 'Chemical Peel',
        })
        expect(text).toContain('Chemical Peel')
        expect(text).toContain('sunscreen')
    })
})
