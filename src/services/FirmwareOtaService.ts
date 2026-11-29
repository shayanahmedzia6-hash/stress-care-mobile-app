/**
 * Firmware catalog + CRC helpers for BLE OTA.
 * Super-admin publishes a release row; phones download .bin and push to band.
 */

export type FirmwareRelease = {
  id: string;
  version: string;
  notes: string | null;
  download_url: string;
  file_size: number | null;
  sha256: string | null;
  active: boolean;
  created_at: string;
};

/** CRC-32 (same poly as ESP32 sketch). */
export function crc32Bytes(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let b = 0; b < 8; b++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function compareSemverLike(a: string, b: string): number {
  const pa = a.replace(/[^0-9.].*$/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.replace(/[^0-9.].*$/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

export async function downloadFirmwareBin(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}
