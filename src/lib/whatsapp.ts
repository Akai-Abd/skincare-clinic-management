/**
 * Utility for building zero-dependency WhatsApp Click-to-Chat deep links.
 * Works seamlessly across mobile WhatsApp and WhatsApp Web without third-party SMS gateways.
 */

export function sanitizePhoneNumber(phone: string): string {
    const digits = phone.replace(/\D/g, '')
    // If 10 digits (common for Indian mobile numbers without country code), prepend 91
    if (digits.length === 10) {
        return `91${digits}`
    }
    return digits
}

export function buildWhatsAppLink(phone: string, message: string): string {
    const cleanPhone = sanitizePhoneNumber(phone)
    if (!cleanPhone) return ''
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
}

export function getAppointmentReminderMessage(params: {
    patientName: string
    clinicName?: string
    date: string
    time: string
    type?: string
}): string {
    const clinic = params.clinicName || 'SkinCare Clinic'
    const aptType = params.type || 'consultation'
    return `Hi ${params.patientName}, this is a gentle reminder from ${clinic} for your upcoming ${aptType} on ${params.date} at ${params.time}. Please reply YES to confirm. Thank you!`
}

export function getPostCareMessage(params: {
    patientName: string
    treatmentName: string
    clinicName?: string
}): string {
    const clinic = params.clinicName || 'SkinCare Clinic'
    return `Hi ${params.patientName}, thank you for visiting ${clinic} today. Following your ${params.treatmentName}, remember to keep the treated area clean, apply prescribed ointments, avoid direct sunlight, and wear sunscreen. Reach out if you notice unusual irritation!`
}
