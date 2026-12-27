/** 24-char hex ids compatible with MongoDB ObjectId, so clients can create records offline. */
export function newId(random: (n: number) => Uint8Array): string {
  const time = Math.floor(Date.now() / 1000).toString(16).padStart(8, '0');
  let rest = '';
  for (const b of random(8)) rest += b.toString(16).padStart(2, '0');
  return time + rest;
}
