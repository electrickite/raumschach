/**
 * Minimal WebSocket server endpoint (RFC 6455) on top of Node's HTTP upgrade event.
 *
 * Handles the handshake, masking, fragmentation, ping/pong and close. Only text
 * messages are supported, no extensions are negotiated, and incoming messages are
 * limited to MAX_MESSAGE bytes because clients only ever send short commands.
 */
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 4096;
const MAX_BUFFERED = 4 * 1024 * 1024;
const PING_INTERVAL = 30_000;

const OP = { continuation: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 };

export function acceptKey(key) {
  return createHash('sha1').update(key + GUID).digest('base64');
}

function encodeFrame(opcode, payload) {
  const { length } = payload;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header.writeUInt16BE(length, 2);
    header[1] = 126;
  } else {
    header = Buffer.alloc(10);
    header.writeBigUInt64BE(BigInt(length), 2);
    header[1] = 127;
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

/** One client connection. Emits "message" (string) and "close". */
export class WebSocketConnection extends EventEmitter {
  #socket;
  #buffer = Buffer.alloc(0);
  #fragments = null;
  #alive = true;
  #closed = false;
  #heartbeat;

  constructor(socket) {
    super();
    this.#socket = socket;
    socket.setNoDelay(true);
    socket.setTimeout(0);
    socket.on('data', (data) => this.#receive(data));
    socket.on('error', () => socket.destroy());
    socket.on('close', () => this.#ended());
    this.#heartbeat = setInterval(() => {
      if (!this.#alive) return socket.destroy();
      this.#alive = false;
      this.#write(OP.ping, Buffer.alloc(0));
    }, PING_INTERVAL);
    this.#heartbeat.unref();
  }

  send(text) {
    this.#write(OP.text, Buffer.from(text));
  }

  close(code = 1000) {
    if (this.#closed) return;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code);
    this.#write(OP.close, payload);
    this.#closed = true;
    this.#socket.end();
    setTimeout(() => this.#socket.destroy(), 2000).unref();
  }

  #write(opcode, payload) {
    if (this.#closed || !this.#socket.writable) return;
    if (this.#socket.writableLength > MAX_BUFFERED) return this.#socket.destroy();
    this.#socket.write(encodeFrame(opcode, payload));
  }

  #ended() {
    clearInterval(this.#heartbeat);
    this.#closed = true;
    this.emit('close');
  }

  #receive(data) {
    if (this.#closed) return;
    this.#buffer = this.#buffer.length > 0 ? Buffer.concat([this.#buffer, data]) : data;
    while (!this.#closed && this.#readFrame());
  }

  /** Consumes one frame from the buffer; returns false when more data is needed. */
  #readFrame() {
    const buffer = this.#buffer;
    if (buffer.length < 2) return false;
    const final = (buffer[0] & 0x80) !== 0;
    const opcode = buffer[0] & 0x0f;
    const reserved = buffer[0] & 0x70;
    const masked = (buffer[1] & 0x80) !== 0;
    let length = buffer[1] & 0x7f;
    let offset = 2;

    if (reserved || !masked) return this.close(1002);
    if (opcode >= 8 && (!final || length > 125)) return this.close(1002);
    if (length === 127) return this.close(1009);
    if (length === 126) {
      if (buffer.length < 4) return false;
      length = buffer.readUInt16BE(2);
      offset = 4;
    }
    if (length > MAX_MESSAGE) return this.close(1009);
    if (buffer.length < offset + 4 + length) return false;

    const mask = buffer.subarray(offset, offset + 4);
    const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    this.#buffer = buffer.subarray(offset + 4 + length);
    this.#handle(opcode, final, payload);
    return true;
  }

  #handle(opcode, final, payload) {
    this.#alive = true;
    switch (opcode) {
      case OP.ping:
        this.#write(OP.pong, payload);
        return;
      case OP.pong:
        return;
      case OP.close:
        this.close(1000);
        return;
      case OP.text:
        if (this.#fragments) return this.close(1002);
        if (final) this.#deliver(payload);
        else this.#fragments = [payload];
        return;
      case OP.continuation: {
        if (!this.#fragments) return this.close(1002);
        this.#fragments.push(payload);
        const size = this.#fragments.reduce((sum, part) => sum + part.length, 0);
        if (size > MAX_MESSAGE) return this.close(1009);
        if (final) {
          const message = Buffer.concat(this.#fragments);
          this.#fragments = null;
          this.#deliver(message);
        }
        return;
      }
      default:
        this.close(opcode === OP.binary ? 1003 : 1002);
    }
  }

  #deliver(payload) {
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(payload);
    } catch {
      return this.close(1007);
    }
    this.emit('message', text);
  }
}

/** Completes the handshake for an "upgrade" request, or rejects it and returns null. */
export function acceptWebSocket(request, socket, head) {
  const key = request.headers['sec-websocket-key'];
  const valid =
    request.method === 'GET' &&
    request.headers.upgrade?.toLowerCase() === 'websocket' &&
    request.headers['sec-websocket-version'] === '13' &&
    /^[A-Za-z0-9+/]{22}==$/.test(key ?? '');
  if (!valid) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return null;
  }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
  );
  if (head.length > 0) socket.unshift(head);
  return new WebSocketConnection(socket);
}
