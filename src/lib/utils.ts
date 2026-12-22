import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const istDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Formats a Date as YYYY-MM-DD in Asia/Kolkata timezone (avoids UTC day drift). */
export function formatISTDate(date: Date = new Date()): string {
  return istDateFormatter.format(date)
}
