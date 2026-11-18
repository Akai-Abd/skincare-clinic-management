/**
 * Financial calculation utilities for clinic billing and invoicing.
 */

export interface BillableItem {
    quantity: number
    unit_price: number
}

export interface InvoiceCalculations {
    subtotal: number
    discountAmount: number
    taxAmount: number
    total: number
}

export function calculateInvoiceTotals(
    items: BillableItem[],
    discountPercent = 0,
    taxPercent = 0
): InvoiceCalculations {
    const subtotal = items.reduce((sum, item) => {
        const qty = Number(item.quantity) || 0
        const price = Number(item.unit_price) || 0
        return sum + qty * price
    }, 0)

    const discountAmount = Number(((subtotal * Math.max(0, discountPercent)) / 100).toFixed(2))
    const discountedSubtotal = Math.max(0, subtotal - discountAmount)
    const taxAmount = Number(((discountedSubtotal * Math.max(0, taxPercent)) / 100).toFixed(2))
    const total = Number((discountedSubtotal + taxAmount).toFixed(2))

    return {
        subtotal: Number(subtotal.toFixed(2)),
        discountAmount,
        taxAmount,
        total,
    }
}
