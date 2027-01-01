// The unlock code for the book. The build holds only its SHA-256, and nothing is sent anywhere.
export async function codeMatches(code: string | undefined, hashes: string[]): Promise<boolean> {
  const text = code?.trim();
  if (!text) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return hashes.includes([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''));
}
