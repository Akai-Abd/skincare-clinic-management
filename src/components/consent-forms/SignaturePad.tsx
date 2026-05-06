'use client'

import { useRef, useEffect, useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Eraser, Check } from "lucide-react"

interface SignaturePadProps {
    onSave: (dataUrl: string) => void
    width?: number
    height?: number
}

export function SignaturePad({ onSave, width = 500, height = 200 }: SignaturePadProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const [isDrawing, setIsDrawing] = useState(false)
    const [hasSignature, setHasSignature] = useState(false)

    const getCtx = useCallback(() => {
        const canvas = canvasRef.current
        if (!canvas) return null
        return canvas.getContext('2d')
    }, [])

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return

        // Set canvas size to match display size for crisp rendering
        const dpr = window.devicePixelRatio || 1
        canvas.width = width * dpr
        canvas.height = height * dpr
        canvas.style.width = `${width}px`
        canvas.style.height = `${height}px`

        const ctx = canvas.getContext('2d')
        if (ctx) {
            ctx.scale(dpr, dpr)
            ctx.lineCap = 'round'
            ctx.lineJoin = 'round'
            ctx.lineWidth = 2
            ctx.strokeStyle = '#e2e8f0'
            // Draw baseline
            ctx.beginPath()
            ctx.moveTo(20, height - 40)
            ctx.lineTo(width - 20, height - 40)
            ctx.stroke()
            // Reset style for actual signature
            ctx.strokeStyle = '#ffffff'
            ctx.lineWidth = 2.5
        }
    }, [width, height])

    const getPos = (e: React.MouseEvent | React.TouchEvent) => {
        const canvas = canvasRef.current
        if (!canvas) return { x: 0, y: 0 }
        const rect = canvas.getBoundingClientRect()

        if ('touches' in e) {
            return {
                x: e.touches[0].clientX - rect.left,
                y: e.touches[0].clientY - rect.top,
            }
        }
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        }
    }

    const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
        const ctx = getCtx()
        if (!ctx) return
        const { x, y } = getPos(e)
        ctx.beginPath()
        ctx.moveTo(x, y)
        setIsDrawing(true)
        setHasSignature(true)
    }

    const draw = (e: React.MouseEvent | React.TouchEvent) => {
        if (!isDrawing) return
        const ctx = getCtx()
        if (!ctx) return
        const { x, y } = getPos(e)
        ctx.lineTo(x, y)
        ctx.stroke()
    }

    const stopDrawing = () => {
        setIsDrawing(false)
    }

    const clear = () => {
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        const dpr = window.devicePixelRatio || 1
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        // Redraw baseline
        ctx.strokeStyle = '#e2e8f0'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(20, height - 40)
        ctx.lineTo(width - 20, height - 40)
        ctx.stroke()
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 2.5
        setHasSignature(false)
    }

    const save = () => {
        const canvas = canvasRef.current
        if (!canvas) return
        const dataUrl = canvas.toDataURL('image/png')
        onSave(dataUrl)
    }

    return (
        <div className="space-y-3">
            <div className="rounded-lg border-2 border-dashed border-white/10 bg-muted/20 p-2 cursor-crosshair">
                <canvas
                    ref={canvasRef}
                    className="rounded-md w-full"
                    style={{ touchAction: 'none' }}
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                />
            </div>
            <div className="flex gap-2 justify-end">
                <Button variant="outline" size="sm" onClick={clear}>
                    <Eraser className="h-4 w-4 mr-1" />
                    Clear
                </Button>
                <Button size="sm" onClick={save} disabled={!hasSignature}>
                    <Check className="h-4 w-4 mr-1" />
                    Apply Signature
                </Button>
            </div>
        </div>
    )
}
