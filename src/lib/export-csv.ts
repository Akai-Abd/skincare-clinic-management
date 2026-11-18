/**
 * Utility to export an array of data objects to CSV and trigger browser download.
 * Zero external dependencies. Uses UTF-8 BOM for full Excel/Sheets compatibility.
 * Features built-in formula sanitization to prevent CSV formula injection (CWE-1236).
 */

export function sanitizeCSVValue(val: unknown): string {
    if (val === null || val === undefined) return '""'
    let strVal = String(val).replace(/"/g, '""')
    // Prevent spreadsheet formula injection when opened in Excel / LibreOffice
    if (/^[=+\-@\t\r]/.test(strVal)) {
        strVal = `'${strVal}`
    }
    return `"${strVal}"`
}

export function generateCSVContent(
    headers: { label: string; key: string }[],
    data: Record<string, unknown>[]
): string {
    const headerRow = headers.map(h => `"${h.label.replace(/"/g, '""')}"`).join(',')
    const rows = data.map(item =>
        headers.map(h => sanitizeCSVValue(item[h.key])).join(',')
    )
    return '\uFEFF' + [headerRow, ...rows].join('\r\n')
}

export function exportToCSV(
    filename: string,
    headers: { label: string; key: string }[],
    data: Record<string, unknown>[]
) {
    if (typeof window === 'undefined') return

    const csvContent = generateCSVContent(headers, data)
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    
    const link = document.createElement('a')
    link.setAttribute('href', url)
    link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
}
