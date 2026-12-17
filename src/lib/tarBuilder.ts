/**
 * Zero-dependency POSIX USTAR .tar archive builder for browser downloads.
 * Preserves executable file modes (0755 vs 0644) for Raspberry Pi / Linux extraction.
 */

export interface TarEntry {
  name: string;
  content: string;
  mode: number; // e.g. 0o755 or 0o644
}

function writeString(buf: Uint8Array, offset: number, str: string, maxLength: number): void {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  const len = Math.min(bytes.length, maxLength);
  for (let i = 0; i < len; i++) {
    buf[offset + i] = bytes[i];
  }
}

function writeOctal(buf: Uint8Array, offset: number, value: number, width: number): void {
  const oct = value.toString(8).padStart(width - 1, '0');
  writeString(buf, offset, oct, width - 1);
  buf[offset + width - 1] = 0;
}

export function buildTarArchive(entries: TarEntry[]): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const mtime = Math.floor(Date.now() / 1000);

  for (const entry of entries) {
    const data = encoder.encode(entry.content);
    const header = new Uint8Array(512);

    // Name (0..99)
    writeString(header, 0, entry.name, 100);
    // File mode (100..107)
    writeOctal(header, 100, entry.mode, 8);
    // UID (108..115) & GID (116..123)
    writeOctal(header, 108, 0, 8);
    writeOctal(header, 116, 0, 8);
    // File size in bytes (124..135)
    writeOctal(header, 124, data.length, 12);
    // Modification time (136..147)
    writeOctal(header, 136, mtime, 12);
    // Checksum placeholder: 8 spaces (148..155)
    for (let i = 148; i < 156; i++) {
      header[i] = 0x20;
    }
    // Typeflag '0' regular file (156)
    header[156] = 0x30;
    // USTAR magic (257..262) & version (263..264)
    writeString(header, 257, 'ustar\0', 6);
    writeString(header, 263, '00', 2);
    // uname / gname
    writeString(header, 265, 'root', 32);
    writeString(header, 297, 'root', 32);

    // Compute unsigned byte checksum
    let checksum = 0;
    for (let i = 0; i < 512; i++) {
      checksum += header[i];
    }
    const chkStr = checksum.toString(8).padStart(6, '0');
    writeString(header, 148, chkStr, 6);
    header[154] = 0;
    header[155] = 0x20;

    chunks.push(header);
    chunks.push(data);

    // Pad data to 512-byte boundary
    const remainder = data.length % 512;
    if (remainder !== 0) {
      chunks.push(new Uint8Array(512 - remainder));
    }
  }

  // Two 512-byte zero blocks terminate a tar archive
  chunks.push(new Uint8Array(1024));

  return new Blob(chunks as BlobPart[], { type: 'application/x-tar' });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
