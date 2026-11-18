/**
 * Utility to export an array of data objects to CSV and trigger browser download.
 * Zero external dependencies. Uses UTF-8 BOM for full Excel/Sheets compatibility.
 */
export function exportToCSV(
    filename: string,
    headers: { label: string; key: string }[],
    data: Record<string, unknown>[]
) {
    if (typeof window === 'undefined') return

    const headerRow = headers.map(h => `"${h.label.replace(/"/g, '""')}"`).join(',')
    
    const rows = data.map(item =>
        headers.map(h => {
            const val = item[h.key]
            if (val === null || val === undefined) return '""'
            const strVal = String(val).replace(/"/g, '""')
            return `"${strVal}"`
        }).join(',')
    )

    const csvContent = '\uFEFF' + [headerRow, ...rows].join('\r\n')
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
