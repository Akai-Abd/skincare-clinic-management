import { expect, test } from '@playwright/test'

test('landing page renders without console or page errors', async ({ page }) => {
    const consoleErrors: string[] = []
    const pageErrors: string[] = []

    page.on('console', msg => {
        if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', err => pageErrors.push(err.message))

    const response = await page.goto('/')
    expect(response?.status() ?? 0).toBeLessThan(400)
    await expect(page.locator('body')).toBeVisible()
    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
})

test('login page renders sign-in form', async ({ page }) => {
    const response = await page.goto('/login')
    expect(response?.status() ?? 0).toBeLessThan(400)
    await expect(page.getByLabel('Email Address')).toBeVisible()
    await expect(page.getByLabel('Password')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign In to Dashboard' })).toBeVisible()
})

test('health endpoint returns 200 JSON', async ({ request }) => {
    const response = await request.get('/api/health')
    expect(response.status()).toBe(200)
    const body = (await response.json()) as { status?: string; app?: string; timestamp?: string }
    expect(body.status).toBe('ok')
    expect(typeof body.app).toBe('string')
    expect(typeof body.timestamp).toBe('string')
})

test('invalid prescription verification code fails gracefully without PHI', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', err => pageErrors.push(err.message))

    const response = await page.goto('/rx/verify/INVALID')
    expect(response?.status() ?? 0).toBeLessThan(500)
    const body = page.locator('body')
    await expect(body).toBeVisible()
    await expect(body).toContainText(/not found|too many requests/i)
    await expect(body).not.toContainText('Authentic Prescription')
    await expect(body).not.toContainText('Prescriber:')
    expect(pageErrors).toEqual([])
})

const e2eEmail = process.env.E2E_EMAIL
const e2ePassword = process.env.E2E_PASSWORD

test.describe('authenticated smoke flows', () => {
    test.skip(!e2eEmail || !e2ePassword, 'Set E2E_EMAIL and E2E_PASSWORD to run authenticated smoke checks')

    test('signs in and loads dashboard, encounters, and billing pages', async ({ page }) => {
        if (!e2eEmail || !e2ePassword) return

        const consoleErrors: string[] = []
        const pageErrors: string[] = []
        page.on('console', msg => {
            if (msg.type() === 'error') consoleErrors.push(msg.text())
        })
        page.on('pageerror', err => pageErrors.push(err.message))

        await page.goto('/login')
        await page.getByLabel('Email Address').fill(e2eEmail)
        await page.getByLabel('Password').fill(e2ePassword)
        await page.getByRole('button', { name: 'Sign In to Dashboard' }).click()
        await page.waitForURL(/\/(dashboard|onboarding|admin)/)

        for (const route of ['/dashboard', '/encounters', '/billing']) {
            const response = await page.goto(route)
            expect(response?.status() ?? 0).toBeLessThan(500)
            await expect(page.locator('body')).toBeVisible()
        }

        expect(consoleErrors).toEqual([])
        expect(pageErrors).toEqual([])
    })
})
