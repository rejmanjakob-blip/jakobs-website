/** The network time messages (SNTP) exchanged with the US Naval Observatory's master clock. Pure, so it can be tested. */
const EPOCH_1900 = 2_208_988_800; // seconds from 1900 (NTP) to 1970 (Unix)

export function timeRequest(nonce: Uint8Array) {
  const packet = new Uint8Array(48);
  packet[0] = 0x23; // version 4, client
  packet.set(nonce.subarray(0, 8), 40); // echoed back, so a stray answer is not mistaken for ours
  return packet;
}

/** How far the local clock is behind the answering one, in ms; null when the answer can't be trusted. */
export function offsetFrom(answer: Uint8Array, nonce: Uint8Array, sent: number, received: number): number | null {
  if (answer.length < 48 || (answer[0]! & 7) !== 4 || answer[0]! >> 6 === 3) return null; // not a server, or its clock is unset
  const stratum = answer[1]!;
  if (stratum < 1 || stratum > 15 || nonce.subarray(0, 8).some((byte, i) => answer[24 + i] !== byte)) return null;
  const view = new DataView(answer.buffer, answer.byteOffset, answer.byteLength);
  const ms = (at: number) => (view.getUint32(at) - EPOCH_1900) * 1000 + view.getUint32(at + 4) / 4_294_967.296;
  return ((ms(32) - sent) + (ms(40) - received)) / 2;
}
