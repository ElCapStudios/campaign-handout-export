// What stops a release build. It returns one line for each thing that is not set.
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export function releaseErrors(manifest, release) {
  const errors = [];
  if (!manifest.author?.trim() || manifest.author === 'AUTHOR_TO_SET') errors.push('set "author" in manifest.json (it is AUTHOR_TO_SET)');
  const hashes = release.codeHashes;
  if (!Array.isArray(hashes) || !hashes.length || !hashes.every((h) => /^[0-9a-f]{64}$/.test(h) && h !== EMPTY))
    errors.push('set "codeHashes" in release.json to the SHA-256 of each unlock code');
  // A Stripe test link has "test_" at the start of its path.
  if (!/^https:\/\/buy\.stripe\.com\/(?!test_)[A-Za-z0-9_-]+$/.test(release.paymentLink ?? ''))
    errors.push('set "paymentLink" in release.json to the live Stripe payment link');
  return errors;
}
