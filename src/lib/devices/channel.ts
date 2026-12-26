import { randomHex } from "@/lib/lan-trust-host";

export type Command =
  | "remote"
  | "discover"
  | "preferences"
  | "set"
  | "start"
  | "update"
  | "progress"
  | "stop"
  | "caption"
  | "sync"
  | "ping";
type Frame = { id: string; command?: Command; body?: unknown; error?: string };
type Message = { iv: string; data: string; sequence: number };
type Responder = (command: Command, body: unknown) => Promise<unknown>;
const text = new TextEncoder();

function encode(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192)
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(out);
}
function decode(base64: string) {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

// The existing pairing secret authenticates both directions. Each socket gets
// fresh challenges from BOTH ends so captured packets cannot be replayed.
export class DeviceLink {
  private tx = 0;
  private rx = 0;
  private closed = false;
  private writing = Promise.resolve();
  private reading = Promise.resolve();
  private readonly pending = new Map<
    string,
    {
      resolve: (value: unknown) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private readonly key: Promise<CryptoKey> | Uint8Array;
  readonly id: string;
  readonly name: string;
  readonly host: string;
  private readonly context: string;
  private readonly side: "host" | "client";
  private readonly send: (message: Message) => void;
  private readonly handle: Responder;
  private readonly onClose: () => void;
  constructor(
    id: string,
    name: string,
    host: string,
    secretHash: string,
    context: string,
    side: "host" | "client",
    send: (message: Message) => void,
    handle: Responder,
    onClose: () => void,
  ) {
    this.id = id;
    this.name = name;
    this.host = host;
    this.context = context;
    this.side = side;
    this.send = send;
    this.handle = handle;
    this.onClose = onClose;
    if (!/^[0-9a-f]{64}$/.test(secretHash)) throw Error("key");
    const bytes = Uint8Array.from(secretHash.match(/../g)!, (s) => parseInt(s, 16));
    // Harbor served over LAN HTTP has getRandomValues but no SubtleCrypto.
    this.key = !crypto.subtle
      ? bytes
      : crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  }
  private aad(side: string, n: number) {
    return text.encode("harbor-device-v1/" + this.context + "/" + side + "/" + n);
  }
  private write(frame: Frame) {
    this.writing = this.writing
      .then(async () => {
        if (this.closed) return;
        const sequence = ++this.tx;
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const plain = text.encode(JSON.stringify(frame));
        const data =
          this.key instanceof Uint8Array
            ? (await import("@noble/ciphers/aes"))
                .gcm(this.key, iv, this.aad(this.side, sequence))
                .encrypt(plain)
            : await crypto.subtle.encrypt(
                { name: "AES-GCM", iv, additionalData: this.aad(this.side, sequence) },
                await this.key,
                plain,
              );
        if (!this.closed)
          this.send({ sequence, iv: encode(iv), data: encode(new Uint8Array(data)) });
      })
      .catch(() => this.close());
  }
  receive(packet: Message) {
    this.reading = this.reading
      .then(async () => {
        if (this.closed) return;
        if (
          packet.sequence !== ++this.rx ||
          typeof packet.data !== "string" ||
          packet.data.length > 2200000 ||
          packet.iv.length !== 16
        )
          throw Error("frame");
        const aad = this.aad(this.side === "host" ? "client" : "host", packet.sequence);
        const bytes =
          this.key instanceof Uint8Array
            ? (await import("@noble/ciphers/aes"))
                .gcm(this.key, decode(packet.iv), aad)
                .decrypt(decode(packet.data))
            : await crypto.subtle.decrypt(
                {
                  name: "AES-GCM",
                  iv: decode(packet.iv),
                  additionalData: aad,
                },
                await this.key,
                decode(packet.data),
              );
        if (this.closed) return;
        const frame = JSON.parse(new TextDecoder().decode(bytes)) as Frame;
        if (typeof frame.id !== "string" || frame.id.length > 80) throw Error("frame");
        if (frame.command) {
          void this.handle(frame.command, frame.body).then(
            (body) => this.write({ id: frame.id, body }),
            (err) =>
              this.write({ id: frame.id, error: err instanceof Error ? err.message : "failed" }),
          );
          return;
        }
        const wait = this.pending.get(frame.id);
        if (!wait) return;
        clearTimeout(wait.timer);
        this.pending.delete(frame.id);
        if (frame.error) wait.reject(new Error(frame.error));
        else wait.resolve(frame.body);
      })
      .catch(() => this.close());
  }
  request(command: Command, body?: unknown, timeout = 6000): Promise<unknown> {
    if (this.closed) return Promise.reject(Error("offline"));
    const id = randomHex(12);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error("timeout"));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ id, command, body });
    });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const wait of this.pending.values()) {
      clearTimeout(wait.timer);
      wait.reject(Error("offline"));
    }
    this.pending.clear();
    this.onClose();
  }
}
