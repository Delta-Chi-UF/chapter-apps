// Generates a VAPID key pair for Web Push. Run: npm run vapid
// The public key goes in wrangler.jsonc vars; the private JWK is stored as a Worker secret (never committed).
import { webcrypto as crypto } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const raw = Buffer.from(await crypto.subtle.exportKey('raw', kp.publicKey)).toString('base64url');
const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
writeFileSync('vapid-keys.json', JSON.stringify({ publicKey: raw, privateJwk: JSON.stringify(jwk) }, null, 2));
console.log('Public key:', raw);
console.log('Wrote vapid-keys.json (gitignored). Store privateJwk with: wrangler secret put VAPID_PRIVATE_JWK');
