/**
 * Utility for building zero-dependency WhatsApp Click-to-Chat deep links.
 * Works globally with clinic-configurable dial codes and specialty-neutral templates.
 */

export function normalizeDialCode(raw: string): string {
    return raw.trim().replace(/[\s+-]/g, '')
}

export function isValidDialCode(raw: string): boolean {
    return /^\d{1,5}$/.test(normalizeDialCode(raw))
}

export function sanitizePhoneNumber(phone: string, defaultDialCode = '91'): string {
    const digits = phone.replace(/\D/g, '')
    if (!digits) return ''
    const cleanDial = defaultDialCode.replace(/\D/g, '') || '91'
    if (digits.length === 10 && cleanDial) {
        return `${cleanDial}${digits}`
    }
    return digits
}

export function buildWhatsAppLink(
    phone: string,
    message: string,
    defaultDialCode = '91'
): string {
    const cleanPhone = sanitizePhoneNumber(phone, defaultDialCode)
    if (!cleanPhone) return ''
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
}

export function getAppointmentReminderMessage(params: {
    patientName: string
    clinicName?: string
    doctorName?: string
    date: string
    time: string
    type?: string
}): string {
    const clinic = params.clinicName || "Doctor's Pro Hospital"
    const doctorPart = params.doctorName ? ` with ${params.doctorName}` : ''
    const aptType = params.type || 'consultation'
    return `Hi ${params.patientName}, this is a reminder from ${clinic} for your upcoming ${aptType}${doctorPart} on ${params.date} at ${params.time}. Please reply YES to confirm. Thank you!`
}

export function getPostCareMessage(params: {
    patientName: string
    treatmentName: string
    clinicName?: string
    aftercareTemplate?: string
}): string {
    const clinic = params.clinicName || "Doctor's Pro Hospital"
    if (params.aftercareTemplate?.trim()) {
        return params.aftercareTemplate
            .replaceAll('{{patient_name}}', params.patientName)
            .replaceAll('{{clinic_name}}', clinic)
            .replaceAll('{{treatment_name}}', params.treatmentName)
    }
    return `Hi ${params.patientName}, thank you for visiting ${clinic} today for your ${params.treatmentName}. Please follow the prescribed instructions carefully and contact the hospital if you experience any unusual symptoms or have questions.`
}

export function getRecallReminderMessage(params: {
    patientName: string
    clinicName?: string
    reason: string
    dueDate: string
}): string {
    const clinic = params.clinicName || "Doctor's Pro Hospital"
    return `Hi ${params.patientName}, ${clinic} would like to remind you that your ${params.reason} is due on ${params.dueDate}. Please reply or call us to book your appointment.`
}
