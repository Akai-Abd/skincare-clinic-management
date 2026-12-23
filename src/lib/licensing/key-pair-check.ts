import { createPrivateKey, createPublicKey, timingSafeEqual } from 'node:crypto'

export interface EcdsaKeyPairCheckResult {
    configured: boolean
    matches: boolean | null
}

/**
 * Checks whether the configured ECDSA P-256 private key PEM derives the exact
 * same SPKI public key DER bytes as the configured public key PEM.
 * Never returns or logs PEM contents.
 */
export function checkEcdsaKeyPairMatch(
    privateKeyPem?: string,
    publicKeyPem?: string,
): EcdsaKeyPairCheckResult {
    const trimmedPrivate = typeof privateKeyPem === 'string' ? privateKeyPem.trim() : ''
    const trimmedPublic = typeof publicKeyPem === 'string' ? publicKeyPem.trim() : ''

    if (!trimmedPrivate || !trimmedPublic) {
        return { configured: false, matches: null }
    }

    try {
        const privateKey = createPrivateKey(trimmedPrivate)
        if (
            privateKey.asymmetricKeyType !== 'ec' ||
            privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
        ) {
            return { configured: true, matches: false }
        }

        const derivedPublicKey = createPublicKey(privateKey)
        const expectedPublicKey = createPublicKey(trimmedPublic)

        if (
            derivedPublicKey.asymmetricKeyType !== 'ec' ||
            expectedPublicKey.asymmetricKeyType !== 'ec'
        ) {
            return { configured: true, matches: false }
        }

        const derivedCurve = derivedPublicKey.asymmetricKeyDetails?.namedCurve
        const expectedCurve = expectedPublicKey.asymmetricKeyDetails?.namedCurve
        if (derivedCurve !== 'prime256v1' || expectedCurve !== 'prime256v1') {
            return { configured: true, matches: false }
        }

        const derivedDer = derivedPublicKey.export({ type: 'spki', format: 'der' })
        const expectedDer = expectedPublicKey.export({ type: 'spki', format: 'der' })

        const matches =
            derivedDer.length === expectedDer.length &&
            timingSafeEqual(derivedDer, expectedDer)

        return { configured: true, matches }
    } catch {
        return { configured: true, matches: false }
    }
}
