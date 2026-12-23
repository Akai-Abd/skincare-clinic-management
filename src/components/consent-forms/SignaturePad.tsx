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
    const containerRef = useRef<HTMLDivElement>(null)
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const lastSizeRef = useRef({ width, height })
    const [isDrawing, setIsDrawing] = useState(false)
    const [hasSignature, setHasSignature] = useState(false)
    const [canvasSize, setCanvasSize] = useState({ width, height })

    const drawBaseline = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number) => {
        const baselineY = Math.max(24, h - Math.round(h * 0.2))
        ctx.strokeStyle = '#e2e8f0'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(16, baselineY)
        ctx.lineTo(w - 16, baselineY)
        ctx.stroke()
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 2.5
    }, [])

    const getCtx = useCallback(() => {
        const canvas = canvasRef.current
        if (!canvas) return null
        return canvas.getContext('2d')
    }, [])

    useEffect(() => {
        const container = containerRef.current
        if (!container) return

        const updateSize = () => {
            const innerWidth = Math.max(220, Math.floor(container.clientWidth - 16))
            const nextWidth = Math.min(width, innerWidth)
            const aspect = height / width
            const nextHeight = Math.max(150, Math.round(nextWidth * aspect))
            if (
                lastSizeRef.current.width !== nextWidth ||
                lastSizeRef.current.height !== nextHeight
            ) {
                lastSizeRef.current = { width: nextWidth, height: nextHeight }
                setCanvasSize({ width: nextWidth, height: nextHeight })
                setHasSignature(false)
            }
        }

        updateSize()
        const observer = new ResizeObserver(updateSize)
        observer.observe(container)
        return () => observer.disconnect()
    }, [width, height])

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return

        // Match backing buffer to displayed container width with device pixel ratio
        const dpr = window.devicePixelRatio || 1
        canvas.width = Math.round(canvasSize.width * dpr)
        canvas.height = Math.round(canvasSize.height * dpr)

        const ctx = canvas.getContext('2d')
        if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
            ctx.clearRect(0, 0, canvasSize.width, canvasSize.height)
            ctx.lineCap = 'round'
            ctx.lineJoin = 'round'
            drawBaseline(ctx, canvasSize.width, canvasSize.height)
        }
    }, [canvasSize, drawBaseline])

    const getPos = (e: React.MouseEvent | React.TouchEvent) => {
        const canvas = canvasRef.current
        if (!canvas) return { x: 0, y: 0 }
        const rect = canvas.getBoundingClientRect()
        const scaleX = rect.width > 0 ? canvasSize.width / rect.width : 1
        const scaleY = rect.height > 0 ? canvasSize.height / rect.height : 1

        if ('touches' in e && e.touches.length > 0) {
            return {
                x: (e.touches[0].clientX - rect.left) * scaleX,
                y: (e.touches[0].clientY - rect.top) * scaleY,
            }
        }
        if ('clientX' in e) {
            return {
                x: (e.clientX - rect.left) * scaleX,
                y: (e.clientY - rect.top) * scaleY,
            }
        }
        return { x: 0, y: 0 }
    }

    const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
        if ('touches' in e) e.preventDefault()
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
        if ('touches' in e) e.preventDefault()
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
        ctx.clearRect(0, 0, canvasSize.width, canvasSize.height)
        drawBaseline(ctx, canvasSize.width, canvasSize.height)
        setHasSignature(false)
    }

    const save = () => {
        const canvas = canvasRef.current
        if (!canvas) return
        const webpUrl = canvas.toDataURL('image/webp', 0.85)
        const dataUrl = webpUrl.startsWith('data:image/webp;base64,')
            ? webpUrl
            : canvas.toDataURL('image/png')
        onSave(dataUrl)
    }

    return (
        <div className="space-y-3">
            <div ref={containerRef} className="w-full overflow-hidden rounded-lg border-2 border-dashed border-white/10 bg-muted/20 p-2 cursor-crosshair">
                <canvas
                    ref={canvasRef}
                    className="rounded-md w-full block mx-auto"
                    style={{
                        maxWidth: `${width}px`,
                        aspectRatio: `${canvasSize.width} / ${canvasSize.height}`,
                        touchAction: 'none',
                    }}
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                />
            </div>
            <div className="flex flex-wrap gap-2 justify-end">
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
