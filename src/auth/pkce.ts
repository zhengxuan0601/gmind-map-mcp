import { createHash, randomBytes } from 'node:crypto'

export interface PkcePair {
	verifier: string
	challenge: string
}

export function computePkceChallenge(verifier: string): string {
	return createHash('sha256').update(verifier).digest('hex')
}

export function generatePkcePair(): PkcePair {
	const verifier = randomBytes(32).toString('base64url')
	const challenge = computePkceChallenge(verifier)
	return { verifier, challenge }
}
