/**
 * Minimal protobuf wire-format reader.
 * Zero external dependencies, pure Web API (DataView + Uint8Array).
 * Zero non-null assertions (!).
 *
 * Client-side copy of src/server/feed/upstox/proto-reader.ts.
 */

export class ProtoReader {
  private pos = 0;
  private readonly view: DataView;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get done(): boolean {
    return this.pos >= this.bytes.length;
  }

  tag(): { fieldNumber: number; wireType: number } {
    const tag = this.varint();
    return { fieldNumber: Number(tag >> 3n), wireType: Number(tag & 7n) };
  }

  varint(): bigint {
    let result = 0n;
    let shift = 0n;
    while (true) {
      if (this.pos >= this.bytes.length) throw new Error("ProtoReader: truncated varint");
      const b = this.bytes[this.pos++];
      if (b === undefined) throw new Error("ProtoReader: unexpected end of buffer");
      result |= BigInt(b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7n;
      if (shift > 63n) throw new Error("ProtoReader: varint too long");
    }
    return result;
  }

  varintNumber(): number { return Number(this.varint()); }

  double(): number {
    if (this.pos + 8 > this.bytes.length) throw new Error("ProtoReader: truncated double");
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  bytesField(): Uint8Array {
    const len = this.varintNumber();
    if (this.pos + len > this.bytes.length) throw new Error("ProtoReader: truncated length-delimited");
    const slice = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }

  string(): string { return new TextDecoder("utf-8").decode(this.bytesField()); }

  skip(wireType: number): void {
    switch (wireType) {
      case 0: this.varint(); break;
      case 1: if (this.pos + 8 > this.bytes.length) throw new Error("truncated"); this.pos += 8; break;
      case 2: { const len = this.varintNumber(); if (this.pos + len > this.bytes.length) throw new Error("truncated"); this.pos += len; break; }
      case 5: if (this.pos + 4 > this.bytes.length) throw new Error("truncated"); this.pos += 4; break;
      default: throw new Error(`ProtoReader: unsupported wire type ${wireType}`);
    }
  }
}
