import assert from "node:assert/strict";
import test from "node:test";

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});

const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
Object.assign(globalThis, {
  fetch: async (url: string, init: RequestInit = {}) => {
    requests.push({ url: String(url), body: init.body ? JSON.parse(String(init.body)) : {} });
    return new Response(JSON.stringify({ ok: true, accepted: true }), { status: 200 });
  },
});

test("TV setup posts only an encrypted data field to a derived room", async (t) => {
  const { startMailbox } = await import("../src/lib/tv-handoff/handoff-mailbox");
  const code = "0123456789ABCDEF";
  const secret = "examplePrivateCredential";
  const traffic: Array<{ url: string; init: RequestInit }> = [];
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    traffic.push({ url, init });
    if (init.method === "POST") return Promise.resolve(new Response(null, { status: 204 }));
    return new Promise((_, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error()));
    });
  });
  let ready!: () => void;
  const opened = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const phone = startMailbox(code, "phone", {
    online: ready,
    offline: assert.fail,
    gone: assert.fail,
    receive: assert.fail,
  });
  t.after(() => phone.close());
  await opened;
  assert.equal(await phone.send({ cmd: { token: code, payload: { session: secret } } }), true);
  phone.close();
  const sent = traffic.find((r) => r.init.method === "POST")!;
  assert.match(
    sent.url,
    /^https:\/\/harborcommunity\.site\/themes\/api\/tv\/v1\/[a-f0-9]{32}\/tv$/,
  );
  assert.equal(sent.init.credentials, "omit");
  assert.deepEqual(Object.keys(JSON.parse(String(sent.init.body))), ["data"]);
  assert.ok(!JSON.stringify(traffic).includes(code));
  assert.ok(!JSON.stringify(traffic).includes(secret));
});

test("scrubber redacts every vector from src-tauri/src/log_privacy.rs", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  for (const input of [
    "Opening https://cdn.torbox.app/download/short-key/file.mkv?token=other-key",
    "https://api.torbox.app/v1/api/torrents/requestdl?token=short&file_id=1",
    "https://user:pass@host.example:8443/d/short/file.mkv#secret",
    "https://real-debrid.example/d/short/file.mkv",
    "https://host.example/%73ecret/file.mkv?api_key=short",
  ]) {
    const out = scrubText(input);
    assert.match(out, /\[REDACTED\]/);
    for (const secret of ["short", "other-key", "user:pass", "%73ecret", "file.mkv"]) {
      assert.ok(!out.includes(secret), out);
    }
  }
  const headers = scrubText(
    "GET /download/short?token=key HTTP/1.1\r\nAuthorization: Bearer tiny\r\nCookie: session=small; other=secret\r\nX-Api-Key: key\r\nHTTP/1.1 403 Forbidden",
  );
  assert.match(headers, /GET \[REDACTED\] HTTP\/1\.1/);
  assert.match(headers, /HTTP\/1\.1 403 Forbidden/);
  for (const secret of ["short", "tiny", "small", "secret", ": key"]) {
    assert.ok(!headers.includes(secret), headers);
  }
  const curl = scrubText(
    [
      "[wall_ms=1794176866229] [curl] trace: > GET /short/key HTTP/1.1",
      "[curl] trace: [HTTP/2] [1] [:path: /short/key]",
      "[curl] trace: < Location: /short/redirect",
      "[curl] trace: > Authorization: Bearer tiny",
      '[curl] trace: * Added cookie sid="small" for domain example.test',
      "[curl] trace: < HTTP/2 206",
      "[curl] trace: > Range: bytes=5199796854-",
      "[curl] trace: < Content-Range: bytes 5199796854-21513062332/21513062333",
    ].join("\n"),
  );
  for (const secret of ["/short", "tiny", "small"]) assert.ok(!curl.includes(secret), curl);
  for (const kept of [
    "wall_ms=1794176866229",
    "HTTP/2 206",
    "Range: bytes=5199796854-",
    "Content-Range: bytes 5199796854-21513062332/21513062333",
  ]) {
    assert.ok(curl.includes(kept), curl);
  }
  assert.equal(scrubText(curl), curl);
  for (const [input, secret] of [
    ["Authorization: Basic dXNlcjpwYXNz", "dXNlcjpwYXNz"],
    ['Authorization: Digest username="u", response="digest-secret"', "digest-secret"],
    ["Authorization:Bearer tight-secret", "tight-secret"],
    ["authorization=bare-secret", "bare-secret"],
    ['{"authorization":"json-secret"}', "json-secret"],
    ["Proxy-Authorization: Basic proxy-secret", "proxy-secret"],
    ["Authorization: 4JmQx2pLw9TzR7bN1cVeK8sD", "4JmQx2pLw9TzR7bN1cVeK8sD"],
  ]) {
    const out = scrubText(input);
    assert.match(out, /\[REDACTED\]/, `${input} -> ${out}`);
    assert.ok(!out.includes(secret), `${input} -> ${out}`);
  }
  assert.equal(
    scrubText("[vo/gpu] Vulkan initialized; dropped frames: 3"),
    "[vo/gpu] Vulkan initialized; dropped frames: 3",
  );
  const ffmpeg = scrubText("[ffmpeg] https://cdn.torbox.app/tiny/file: HTTP error 403");
  assert.ok(ffmpeg.includes("cdn.torbox.app") && ffmpeg.includes("HTTP error 403"), ffmpeg);
  assert.ok(!ffmpeg.includes("tiny"), ffmpeg);
});

test("scrubber removes base64url tokens, emails, user folders and IPs", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  const jwt =
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
  const out = scrubText(
    `invalid jwt ${jwt}\ncookie: sid=abcdef1234567890\nmail someone@example.com from C:\\Users\\alice\\AppData at 192.168.1.20`,
  );
  for (const leaked of [
    "eyJzdWIi",
    "adQssw5c",
    "abcdef1234567890",
    "someone@",
    "alice",
    "192.168",
  ]) {
    assert.ok(!out.includes(leaked), `${leaked} leaked: ${out}`);
  }
});

test("scrubber keeps the app's own stack frames readable on every platform", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  for (const frame of [
    "at PlayerView (http://tauri.localhost/assets/player-Dk2Lm.js:12:3456)",
    "at PlayerView (https://tauri.localhost/assets/player-Dk2Lm.js:12:3456)",
    "at PlayerView (tauri://localhost/assets/player-Dk2Lm.js:12:3456)",
    "Source: http://tauri.localhost/assets/index-Ab12Cd.js:3:99",
  ]) {
    assert.equal(scrubText(frame), frame);
  }
  const devFrame = "at PlayerView (http://localhost:1420/src/views/player.tsx:88:7)";
  assert.notEqual(
    scrubText(devFrame),
    devFrame,
    "a local port is not the app unless it is location.origin",
  );
  Object.assign(globalThis, { location: { origin: "http://localhost:1420" } });
  try {
    assert.equal(scrubText(devFrame), devFrame);
  } finally {
    delete (globalThis as { location?: unknown }).location;
  }
  assert.equal(
    scrubText("at useResumeAutosave (http://tauri.localhost/assets/a.js:1:2)"),
    "at useResumeAutosave (http://tauri.localhost/assets/a.js:1:2)",
  );
});

test("scrubber treats Harbor's local servers like any other host", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  for (const [input, secrets] of [
    [
      "http://127.0.0.1:11470/hlsv2/abc/master.m3u8?mediaURL=https%3A%2F%2Fx.download.real-debrid.com%2Fd%2FQWERTYUIOPASDFGH%2Fmovie.mkv&videoCodecs=h264",
      ["QWERTYUIOPASDFGH", "real-debrid", "mediaURL"],
    ],
    ["http://127.0.0.1:8898/login?code=AQBxyzSECRETCODE12345&state=s1", ["AQBxyz", "state=s1"]],
    ["http://127.0.0.1:11471/?key=supersecretremotekey1", ["supersecretremotekey1"]],
    [
      "http://localhost:32400/library/metadata/1?X-Plex-Token=abcDEF123ghiJKL456",
      ["abcDEF123ghiJKL456"],
    ],
    ["http://admin:hunter2pass@localhost:4567/api/graphql:1:2", ["admin", "hunter2pass"]],
    ["http://tauri.localhost/search?q=my%20private%20search#/x", ["private", "#/x"]],
  ] as const) {
    const out = scrubText(input);
    for (const secret of secrets) assert.ok(!out.includes(secret), `${input} -> ${out}`);
  }
  assert.equal(
    scrubText("http://tauri.localhost/search?q=my%20private%20search#/x"),
    "http://tauri.localhost/search",
  );
  assert.equal(
    scrubText("https://media.example.com:8443"),
    "https://media.example.com:8443/[REDACTED]",
  );
});

test("scrubber covers IPv6, encoded user folders and letter-only tokens", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  for (const [input, secret] of [
    ["connect to [fe80::1c2b:3cff:fe4d:5e6f]:8080", "fe4d"],
    ["peer 2001:db8:85a3::8a2e:370:7334 refused", "8a2e"],
    ["asset://localhost/%2FUsers%2Fameer%2FMovies%2Ffam.mkv", "ameer"],
    ["open C%3A%5CUsers%5Cameer%5CVideos failed", "ameer"],
    ["sess abcdefghijKLMNOPqrstuv_wxyz", "abcdefghijKLMNOPqrstuv"],
    ["Invalid API key 'abcdefghijKLMNOPqrstuv'", "abcdefghijKLMNOPqrstuv"],
    ['invalid key "abcdefghijKLMNOPqrstuv" for addon', "abcdefghijKLMNOPqrstuv"],
    ['{\n  "session": "abcdefghijKLMNOPqrstuv"\n}', "abcdefghijKLMNOPqrstuv"],
    ['["abcdefghijKLMNOPqrstuv"]', "abcdefghijKLMNOPqrstuv"],
    ["rejected abcdefghijKLMNOPqrstuv (401)", "abcdefghijKLMNOPqrstuv"],
    ["user abcdefghijKLMNOPqrstuv@", "abcdefghijKLMNOPqrstuv"],
    ["blob Zm9vYmFyYmF6+cXV4/cXV1eA9Zm9vYmFyYmF6cXV4cXV1eA==", "Zm9vYmFy"],
    ["key k3J+8sQ2/Wm1Zm9vYmFyYmF6cXV4cXV1eA9Zm9vYmFy==", "k3J+8sQ2"],
    [
      "GET https://app.harbor.site/api-proxy/x.strem.fun/eyJhbGciOiJIUzI1NiJ9abc/manifest.json",
      "eyJhbGci",
    ],
  ]) {
    const out = scrubText(input);
    assert.ok(!out.includes(secret), `${input} -> ${out}`);
  }
  for (const kept of [
    "[12:00:01] [vo/gpu] dropped frames: 3",
    "at useResumeAutosave (http://tauri.localhost/assets/a.js:1:2)",
    "    at PlayerViewContainerElement (http://tauri.localhost/assets/a.js:1:2)",
    "TypeError: Cannot read properties of null (reading 'getBoundingClientRect')",
    "Object.handleSubscriptionChanges@tauri://localhost/assets/a.js:4:5",
    "TypeError: Cannot read properties of undefined (reading 'thumbnailOverlayTimeStatusRenderer')",
    "at createSubtitleFpsAvailabilityController (http://tauri.localhost/assets/index-Dk2Lm.js:12:3456)",
  ]) {
    assert.equal(scrubText(kept), kept);
  }
  for (const [input, secret] of [
    ["sess QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZn", "QUJDREVGR0hJ"],
    ["note thumbnailOverlayTimeStatusRenderer here", "thumbnailOverlayTimeStatusRenderer"],
  ]) {
    assert.ok(!scrubText(input).includes(secret), `${input} -> ${scrubText(input)}`);
  }
});

test("native and uploaded diagnostics scrub the same compressed IPv6 forms", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  const { default: vectors } = await import("./fixtures/diagnostic-ipv6.json", {
    with: { type: "json" },
  });
  for (const [input, expected] of vectors) assert.equal(scrubText(input), expected);
});

test("scrubber finds every IPv6 form with three or more colons", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  for (const [input, expected] of [
    ["http://[::ffff:192.0.2.128]:8080/api", "http://[<ip>]:8080/[REDACTED]"],
    ["connect to [::ffff:c000:280]:8080 failed", "connect to [<ip>]:8080 failed"],
    ["peer 2001:db8:: refused", "peer <ip> refused"],
    ["peer ::1:2:3:4 refused", "peer <ip> refused"],
    ["peer:2001:db8:85a3::8a2e:370:7334 refused", "peer:<ip> refused"],
    ["connect 2001:db8::1: refused", "connect <ip>: refused"],
    ["peer 2001:db8:1:2:3:4:5:6 refused", "peer <ip> refused"],
    ["peer ::2:3:4:5:6:7:8 refused", "peer <ip> refused"],
    ["peer 2001:db8::1:2:3:4:5:6 refused", "peer <ip>:6 refused"],
  ]) {
    assert.equal(scrubText(input), expected);
  }
  for (const kept of [
    "[12:34:56] [harbor::cast] renderer ready",
    "harbor::add:12:5 and std::fmt::Debug",
    "cast::add::12 done",
    "abc::def::add done",
    "mac aa:bb:cc:dd:ee:ff",
    "took 1:02:03:04",
    "span ab:cd::12345 done",
  ]) {
    assert.equal(scrubText(kept), kept);
  }
});

test("scrubber hides a user folder whose name has spaces", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  for (const [input, expected] of [
    ["open C:\\Users\\John Doe\\AppData\\x.log", "open C:\\Users\\<user>\\AppData\\x.log"],
    ["open /Users/Mary Ann Smith/Movies/a.mkv", "open /Users/<user>/Movies/a.mkv"],
    ["copy C:\\Users\\alex to D:\\backup", "copy C:\\Users\\<user> to D:\\backup"],
    ["from /home/alex and /home/sam", "from /home/<user> and /home/<user>"],
    ["open c:\\users\\Ana Maria de Souza\\x.log", "open c:\\users\\<user>\\x.log"],
    ["open C:\\Users\\John  Doe\\x.log", "open C:\\Users\\<user>\\x.log"],
    ['open "C:\\Users\\John Doe" failed', 'open "C:\\Users\\<user>" failed'],
    ["open 'C:\\Users\\John Doe' failed", "open 'C:\\Users\\<user>' failed"],
    ['user=/home/alex status="ok"', 'user=/home/<user> status="ok"'],
    ['{"msg":"open /home/alex failed"}', '{"msg":"open /home/<user> failed"}'],
    ["path=/home/alex, other=/home/bob", "path=/home/<user> other=/home/<user>"],
    ["path=/home/alex; other=/home/bob", "path=/home/<user> other=/home/<user>"],
    ["read /home/alex: Input/output error", "read /home/<user> Input/output error"],
    ["read /home/alex, see docs/x", "read /home/<user> see docs/x"],
    ["[/home/alex] loading a/b", "[/home/<user> loading a/b"],
    ["open C:\\Users\\Pat O'Brien\\x.log", "open C:\\Users\\<user>\\x.log"],
    ["open C:\\Users\\O'Brien\\x.log", "open C:\\Users\\<user>\\x.log"],
    ["open C:\\Users\\One Two Three Four Five\\x.log", "open C:\\Users\\<user>\\x.log"],
    ['dir=C:\\Users\\alex mode="rw"', 'dir=C:\\Users\\<user> mode="rw"'],
    ["dir=/Users/alex other=/Users/sam", "dir=/Users/<user> other=/Users/<user>"],
    ["copy C:\\Users\\alex from docs/x", "copy C:\\Users\\<user> from docs/x"],
    ["read /home/alex Input/output error", "read /home/<user> Input/output error"],
    ["read /Users/alex: Input/output error", "read /Users/<user> Input/output error"],
    ["[/Users/alex] loading a/b", "[/Users/<user> loading a/b"],
    ["read /Users/alex, see docs/x", "read /Users/<user> see docs/x"],
    ["read /Users/alex; see docs/x", "read /Users/<user> see docs/x"],
    ["read /Users/alex| see docs/x", "read /Users/<user> see docs/x"],
    ["open \"C:\\Users\\Pat O'Brien failed", "open \"C:\\Users\\<user> O'Brien failed"],
    ['open "C:\\Users\\Pat O\'Brien" failed', 'open "C:\\Users\\<user>" failed'],
    ['open "/Users/Mary Ann" failed', 'open "/Users/<user>" failed'],
    ["open '/Users//Mary Ann' failed", "open '/Users//<user>' failed"],
    ["open /Users//Mary Ann/x.log", "open /Users//<user>/x.log"],
    ["open /Users//alex failed", "open /Users//<user> failed"],
    ["open /home//alex failed", "open /home//<user> failed"],
    ["'/Users/alex' to 'docs/x'", "'/Users/<user>' to 'docs/x'"],
    ["'/Users/alex' to docs/x", "'/Users/<user>' to docs/x"],
  ]) {
    assert.equal(scrubText(input), expected);
    assert.equal(scrubText(expected), expected);
  }
});

test("scrubber cuts proxied addresses under the app origin however the path is spelled", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  for (const path of [
    "/api-proxy/",
    "//api-proxy/",
    "/API-Proxy/",
    "/%61pi-proxy/",
    "/api-proxy%2F",
    "/%2e%2fapi-proxy/",
    "/foo/%2e%2e%2fapi-proxy/",
    "/%2561pi-proxy/",
    "/api-proxy%5c",
    "/api-proxy;x=1/",
  ]) {
    assert.equal(
      scrubText(`http://tauri.localhost${path}addon.example/secret12345/x`),
      "http://tauri.localhost/[REDACTED]",
      path,
    );
  }
  // Only http URLs turn a backslash into a slash; tauri: ones keep it.
  assert.equal(
    scrubText("tauri://localhost/api-proxy\\addon.example/secret12345/x"),
    "tauri://localhost/[REDACTED]",
  );
  for (const own of ["/assets/api-proxy-Dk2Lm.js:1:2", "/api-proxy-notes/a.js:1:2"]) {
    assert.equal(scrubText(`http://tauri.localhost${own}`), `http://tauri.localhost${own}`);
  }
});

test("scrubber makes a bounded number of passes over large diagnostic inputs", async () => {
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  const line = JSON.stringify({ infoHash: "a".repeat(20) + "0123456789abcdef0123", note: "x." });
  const input = (scale: number) =>
    Array.from({ length: 750 * scale }, () => line).join("\n") +
    "a".repeat(6_250 * scale) +
    "x.".repeat(3_125 * scale);
  const work = (text: string) => {
    const replace = String.prototype.replace;
    let chars = 0;
    try {
      String.prototype.replace = function (...args) {
        chars += this.length;
        return Reflect.apply(replace, this, args);
      };
      const result = scrubText(text);
      assert.equal(result.includes("0123456789abcdef0123"), false);
      return chars;
    } finally {
      String.prototype.replace = replace;
    }
  };
  assert.ok(work(input(8)) <= 9 * work(input(1)));
});

test("redaction values include every secret-store string, longest first", async () => {
  const { collectRedactionValues } = await import("../src/lib/diagnostics/collect-runtime");
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  store.set("harbor.settings-secrets.v1", JSON.stringify({ omdbKey: "a1b2c3d4" }));
  store.set(
    "harbor.iptv.credentials.v1",
    JSON.stringify({ p1: { username: "tvviewer9", server: "http://iptv.example:8080" } }),
  );
  store.set("harbor.prefs", JSON.stringify({ mpvToken: "abcd1234" }));
  store.set("harbor.prefs2", JSON.stringify({ mpvToken: "abcd1234efgh" }));
  const values = collectRedactionValues();
  for (const secret of ["a1b2c3d4", "tvviewer9", "abcd1234", "abcd1234efgh"]) {
    assert.ok(values.includes(secret), `${secret} missing from ${values.join(",")}`);
  }
  assert.ok(!values.includes("http://iptv.example:8080"), "a server URL stays readable for triage");
  for (let i = 1; i < values.length; i += 1) {
    assert.ok(values[i - 1].length >= values[i].length, values.join(","));
  }
  assert.equal(scrubText("x abcd1234efgh y", values), "x [REDACTED] y");
  for (const key of [
    "harbor.settings-secrets.v1",
    "harbor.iptv.credentials.v1",
    "harbor.prefs",
    "harbor.prefs2",
  ]) {
    store.delete(key);
  }
});

test("redaction values include short and all-digit secrets", async () => {
  const { collectRedactionValues } = await import("../src/lib/diagnostics/collect-runtime");
  const secrets = {
    "harbor.plugin.secret.v1.demo.key": "abc1234567",
    "harbor.plugin.secret.v1.demo.pin": "987654321",
    "harbor.lastfm.v1": "1234567890",
  };
  const quoted = "harbor.plugin.secret.v1.demo.quoted";
  for (const [key, value] of Object.entries(secrets)) store.set(key, value);
  store.set(quoted, JSON.stringify("pass word 1"));
  try {
    const values = collectRedactionValues();
    for (const secret of [...Object.values(secrets), "pass word 1"]) {
      assert.ok(values.includes(secret), `${secret} missing from ${values.join(",")}`);
    }
  } finally {
    for (const key of [...Object.keys(secrets), quoted]) store.delete(key);
  }
});

test("error capture costs nothing and the report scrubs once", async () => {
  const bug = await import("../src/lib/bug-report");
  store.set("harbor.debrid", JSON.stringify({ apiKey: "stored-secret-value" }));
  const listeners: Record<string, (e: unknown) => void> = {};
  Object.assign(globalThis, {
    window: {
      addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] = fn),
    },
  });
  bug.installBugReportErrorCapture();
  listeners.error({ message: "boom stored-secret-value", filename: "" });
  const recent = bug.getRecentErrors();
  assert.ok(recent.at(-1)?.msg.includes("[REDACTED]"));
  assert.ok(!recent.at(-1)?.msg.includes("stored-secret-value"));
});

test("watch sharing follows only the signed-in owner's profile", async () => {
  const auth = await import("../src/lib/theme-auth");
  const sharing = await import("../src/lib/social/watch-sharing");
  const { reportOwnProfileWrite: reportOwnProfile } =
    await import("../src/lib/social/own-profile-sink");
  assert.equal(sharing.sharesWatchActivity(), false, "signed out shares nothing");
  auth.applyAuthResult({
    token: "t",
    refresh: "r",
    user: { id: "u1", username: "me", handle: "me" },
  });
  assert.equal(sharing.sharesWatchActivity(), false, "unknown state shares nothing");
  reportOwnProfile({ handle: "me", isOwner: false, shareActivity: true });
  assert.equal(sharing.sharesWatchActivity(), false, "not the owner");
  reportOwnProfile({ handle: "someone-else", isOwner: true, shareActivity: true });
  assert.equal(sharing.sharesWatchActivity(), false, "a late reply for another account is ignored");
  reportOwnProfile({ handle: "Me", isOwner: true, shareActivity: true, private: false });
  assert.equal(sharing.sharesWatchActivity(), true);
  reportOwnProfile({ handle: "me", isOwner: true });
  assert.equal(sharing.sharesWatchActivity(), true, "a reply without the field changes nothing");
  reportOwnProfile({ handle: "me", isOwner: true, shareActivity: true, private: true });
  assert.equal(sharing.sharesWatchActivity(), false, "a private profile shares nothing");
  reportOwnProfile({ handle: "me", isOwner: true, shareActivity: true });
  auth.applyAuthResult({
    token: "t2",
    refresh: "r2",
    user: { id: "u2", username: "o", handle: "other" },
  });
  assert.equal(sharing.sharesWatchActivity(), false, "switching account forgets the answer");
});

test("stats and activity uploads wait for sharing", async () => {
  const auth = await import("../src/lib/theme-auth");
  const { reportOwnProfileWrite: reportOwnProfile } =
    await import("../src/lib/social/own-profile-sink");
  const { pushStats } = await import("../src/lib/social/stats-sync");
  auth.applyAuthResult({
    token: "t3",
    refresh: "r3",
    user: { id: "u3", username: "s", handle: "s" },
  });
  requests.length = 0;
  await pushStats(10, 2, 3, 4, 500);
  assert.equal(
    requests.filter((r) => r.url.includes("/u/me/stats")).length,
    0,
    "unknown: no upload",
  );
  reportOwnProfile({ handle: "s", isOwner: true, shareActivity: false });
  await pushStats(10, 2, 3, 4, 500);
  assert.equal(requests.filter((r) => r.url.includes("/u/me/stats")).length, 0, "off: no upload");
  reportOwnProfile({ handle: "s", isOwner: true, shareActivity: true });
  await pushStats(10, 2, 3, 4, 500);
  assert.equal(requests.filter((r) => r.url.includes("/u/me/stats")).length, 1, "on: one upload");
});

function deferredProfiles() {
  const pending: Array<{ url: string; resolve: (body: unknown) => void }> = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((url: string) => {
    if (!String(url).includes("/social/u/")) return realFetch(url);
    return new Promise<Response>((resolve) =>
      pending.push({
        url: String(url),
        resolve: (body) => resolve(new Response(JSON.stringify(body), { status: 200 })),
      }),
    );
  }) as typeof fetch;
  const settle = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { pending, settle, restore: () => void (globalThis.fetch = realFetch) };
}

test("switching account during a sharing read starts a read for the new account", async () => {
  const auth = await import("../src/lib/theme-auth");
  const sharing = await import("../src/lib/social/watch-sharing");
  const net = deferredProfiles();
  try {
    auth.applyAuthResult({
      token: "ta",
      refresh: "ra",
      user: { id: "ua", username: "a", handle: "alice" },
    });
    const first = sharing.refreshOwnSharing();
    await net.settle();
    auth.applyAuthResult({
      token: "tb",
      refresh: "rb",
      user: { id: "ub", username: "b", handle: "bob" },
    });
    const second = sharing.refreshOwnSharing();
    assert.notEqual(second, first, "bob must not reuse alice's read");
    await net.settle();
    assert.deepEqual(
      net.pending.map((p) => p.url.split("/u/")[1]),
      ["alice", "bob"],
    );
    net.pending[0].resolve({ handle: "alice", isOwner: true, shareActivity: true });
    net.pending[1].resolve({ handle: "bob", isOwner: true, shareActivity: true });
    await Promise.all([first, second]);
    assert.equal(sharing.sharesWatchActivity(), true, "bob's own answer applies");
  } finally {
    net.restore();
  }
});

test("an earlier appearance reply cannot reopen sharing or replace the private card", async () => {
  const auth = await import("../src/lib/theme-auth");
  const sharing = await import("../src/lib/social/watch-sharing");
  const { saveCardAppearance } = await import("../src/lib/social/profile-card-appearance");
  const { loadProfileCardSummary } = await import("../src/lib/social/profile-card-summary");
  const { setPrivate } = await import("../src/lib/social/privacy");
  auth.applyAuthResult({
    token: "te",
    refresh: "re",
    user: { id: "ue", username: "e", handle: "eve" },
  });
  const summary = { handle: "eve", isOwner: true, shareActivity: true };
  const original = globalThis.fetch;
  const appearance = Promise.withResolvers<Response>();
  const sent = Promise.withResolvers<void>();
  globalThis.fetch = async (_url, init) => {
    if (JSON.parse(String(init?.body)).private) return Response.json({ ...summary, private: true });
    sent.resolve();
    return appearance.promise;
  };
  try {
    const saving = saveCardAppearance({});
    await sent.promise;
    await setPrivate(true);
    appearance.resolve(Response.json(summary));
    await saving;
    assert.equal(sharing.sharesWatchActivity(), false);
    assert.equal((await loadProfileCardSummary("eve")).private, true);
  } finally {
    globalThis.fetch = original;
  }
});

test("a stale card read cannot replace a newer private summary", async () => {
  const auth = await import("../src/lib/theme-auth");
  const { loadProfileCardSummary, publishProfileCardSummary } =
    await import("../src/lib/social/profile-card-summary");
  auth.applyAuthResult({
    token: "tf",
    refresh: "rf",
    user: { id: "uf", username: "f", handle: "fay" },
  });
  const net = deferredProfiles();
  try {
    const read = loadProfileCardSummary("fay");
    await net.settle();
    const summary = { handle: "fay", isOwner: true, shareActivity: true, private: true };
    publishProfileCardSummary(summary as Parameters<typeof publishProfileCardSummary>[0]);
    net.pending.at(-1)!.resolve({ ...summary, private: false });
    assert.equal((await read).private, true);
    assert.equal((await loadProfileCardSummary("fay")).private, true);
  } finally {
    net.restore();
  }
});

test("repeated focus refreshes sharing and teardown removes the listener", async () => {
  const { hookHarness, flushPromises } = await import("./helpers/hook-harness");
  const events = new EventTarget();
  let reads = 0;
  const hook = hookHarness(
    "src/lib/social/watch-sharing.ts",
    "useSharesWatchActivity",
    {
      "@/lib/theme-auth": {
        currentAuthor: () => ({ id: "owner", handle: "owner" }),
        subscribeAuthor: () => () => {},
      },
      "./own-profile-sink": { setOwnProfileSink() {}, foldHandle: String },
      "@/views/profile/profile-api": { fetchSummary: async () => reads++ },
    },
    { window: events },
  );
  hook.render();
  await flushPromises();
  for (let i = 0; i < 2; i++) {
    events.dispatchEvent(new Event("focus"));
    await flushPromises();
  }
  hook.unmount();
  events.dispatchEvent(new Event("focus"));
  await flushPromises();
  assert.equal(reads, 3);
});

test("an owner read clears a legacy Letterboxd card only while published", async () => {
  const auth = await import("../src/lib/theme-auth");
  const { fetchSummary } = await import("../src/views/profile/profile-api");
  auth.applyAuthResult({
    token: "tl",
    refresh: "rl",
    user: { id: "ul", username: "l", handle: "lee" },
  });
  const original = globalThis.fetch;
  const cleared: unknown[] = [];
  let legacy: unknown = { username: "legacy" };
  globalThis.fetch = async (_url, init) => {
    if (init?.method === "PATCH") {
      cleared.push(JSON.parse(String(init.body)));
      legacy = null;
    }
    return Response.json({ handle: "lee", isOwner: true, letterboxd: legacy });
  };
  try {
    await fetchSummary("lee");
    await fetchSummary("lee");
    assert.deepEqual(cleared, [{ letterboxd: null }]);
  } finally {
    globalThis.fetch = original;
  }
});

test("a read sent before a sharing write cannot undo it", async () => {
  const auth = await import("../src/lib/theme-auth");
  const sharing = await import("../src/lib/social/watch-sharing");
  const { reportOwnProfileWrite } = await import("../src/lib/social/own-profile-sink");
  const net = deferredProfiles();
  try {
    auth.applyAuthResult({
      token: "tc",
      refresh: "rc",
      user: { id: "uc", username: "c", handle: "carol" },
    });
    reportOwnProfileWrite({ handle: "carol", isOwner: true, shareActivity: true });
    const read = sharing.refreshOwnSharing();
    await net.settle();
    reportOwnProfileWrite({ handle: "carol", isOwner: true, shareActivity: false });
    assert.equal(sharing.sharesWatchActivity(), false, "after the PATCH reply");
    net.pending.at(-1)!.resolve({ handle: "carol", isOwner: true, shareActivity: true });
    await read;
    assert.equal(sharing.sharesWatchActivity(), false, "the older read lands and is dropped");
    const next = sharing.refreshOwnSharing();
    await net.settle();
    reportOwnProfileWrite({ handle: "someone-else", isOwner: true, shareActivity: false });
    net.pending.at(-1)!.resolve({ handle: "carol", isOwner: true, shareActivity: true });
    await next;
    assert.equal(
      sharing.sharesWatchActivity(),
      true,
      "another account's write does not drop carol's read",
    );
  } finally {
    net.restore();
  }
});

test("a write reply without sharing fields does not drop the read that has them", async () => {
  const auth = await import("../src/lib/theme-auth");
  const sharing = await import("../src/lib/social/watch-sharing");
  const { reportOwnProfileWrite } = await import("../src/lib/social/own-profile-sink");
  const net = deferredProfiles();
  try {
    auth.applyAuthResult({
      token: "td",
      refresh: "rd",
      user: { id: "ud", username: "d", handle: "dave" },
    });
    const read = sharing.refreshOwnSharing();
    await net.settle();
    reportOwnProfileWrite({ handle: "dave", isOwner: true });
    net.pending.at(-1)!.resolve({ handle: "dave", isOwner: true, shareActivity: true });
    await read;
    assert.equal(sharing.sharesWatchActivity(), true);
  } finally {
    net.restore();
  }
});

test("the live-watching switch shows the stored setting and follows saved sharing, not the form", async () => {
  const { liveSwitchState } = await import("../src/lib/social/watch-sharing");
  assert.deepEqual(liveSwitchState(true, false, false, false), {
    on: true,
    enabled: false,
    hint: "needsSharing",
  });
  assert.deepEqual(
    liveSwitchState(false, false, true, false),
    { on: false, enabled: false, hint: "save" },
    "turning sharing on in the form does not unlock the switch before Save",
  );
  assert.deepEqual(
    liveSwitchState(true, true, false, true),
    { on: true, enabled: true, hint: "save" },
    "turning sharing off in the form keeps showing what is still published",
  );
  assert.deepEqual(liveSwitchState(true, true, true, true), {
    on: true,
    enabled: true,
    hint: null,
  });
});

test("crowd sync reports leave out the IMDb id and audio fingerprint", async () => {
  const { reportVerifiedSync } = await import("../src/lib/subtitles/autosync/crowd-db");
  const cues = Array.from({ length: 12 }, (_, i) => [i * 5, i * 5 + 2] as [number, number]);
  const ctx = {
    cues,
    durationSec: 3600,
    moviehash: "0123456789abcdef",
    meta: { imdbId: "tt0111161" },
  };
  requests.length = 0;
  const ok = await reportVerifiedSync(
    ctx as Parameters<typeof reportVerifiedSync>[0],
    { kind: "affine", offsetSec: 1.5, ratio: 1 },
    0.95,
    { baseUrl: "https://sync.example" },
  );
  assert.equal(ok, true);
  const sent = requests.at(-1)?.body ?? {};
  assert.deepEqual(Object.keys(sent).sort(), [
    "confidence",
    "durationMs",
    "moviehash",
    "offsetMs",
    "ratio",
    "subTimelineHash",
  ]);
  assert.equal(sent.moviehash, "0123456789abcdef", "the file hash still identifies the release");
});

test("crowd feedback sends only the subtitle hash and the verdict", async () => {
  const { reportCrowdFeedback } = await import("../src/lib/subtitles/autosync/crowd-db");
  const cues = Array.from({ length: 12 }, (_, i) => [i * 5, i * 5 + 2] as [number, number]);
  requests.length = 0;
  await reportCrowdFeedback(cues, true, { baseUrl: "https://sync.example" });
  assert.deepEqual(Object.keys(requests.at(-1)?.body ?? {}).sort(), ["good", "subTimelineHash"]);
});

test("crowd lookups send only what the server matches on", async () => {
  const { lookupCrowdSync, crowdConfigFromSettings } =
    await import("../src/lib/subtitles/autosync/crowd-db");
  const cues = Array.from({ length: 12 }, (_, i) => [i * 7, i * 7 + 3] as [number, number]);
  requests.length = 0;
  await lookupCrowdSync(
    { cues, durationSec: 5400, moviehash: "fedcba9876543210" } as Parameters<
      typeof lookupCrowdSync
    >[0],
    { baseUrl: "https://sync.example" },
  );
  const url = new URL(requests.at(-1)?.url ?? "");
  assert.deepEqual([...url.searchParams.keys()].sort(), ["mh", "sub"]);
  requests.length = 0;
  await lookupCrowdSync(
    { cues, durationSec: 5400, moviehash: "/home/ann/x.mkv" } as Parameters<
      typeof lookupCrowdSync
    >[0],
    { baseUrl: "https://sync.example" },
  );
  assert.deepEqual(
    [...new URL(requests.at(-1)?.url ?? "").searchParams.keys()],
    ["sub"],
    "a value that is not a 16-hex file hash is not sent",
  );
  requests.length = 0;
  await lookupCrowdSync(
    { cues, durationSec: 5400, moviehash: "/home/ann/0123456789abcdef.mkv" } as Parameters<
      typeof lookupCrowdSync
    >[0],
    { baseUrl: "https://sync.example" },
  );
  assert.deepEqual(
    [...new URL(requests.at(-1)?.url ?? "").searchParams.keys()],
    ["sub"],
    "a path that only contains 16 hex characters is not sent either",
  );
  assert.deepEqual(Object.keys(crowdConfigFromSettings({}) ?? {}).sort(), [
    "baseUrl",
    "optOut",
    "userAgent",
  ]);
});

test("stats pushes carry only the counts", async () => {
  const auth = await import("../src/lib/theme-auth");
  const { reportOwnProfileWrite } = await import("../src/lib/social/own-profile-sink");
  const { pushStats } = await import("../src/lib/social/stats-sync");
  auth.applyAuthResult({
    token: "ts",
    refresh: "rs",
    user: { id: "us", username: "q", handle: "q" },
  });
  reportOwnProfileWrite({ handle: "q", isOwner: true, shareActivity: true });
  requests.length = 0;
  await pushStats(10, 2, 3, 4, 500);
  const body = requests.find((r) => r.url.includes("/u/me/stats"))?.body ?? {};
  assert.deepEqual(Object.keys(body).sort(), [
    "episodesWatched",
    "mangaRead",
    "minutesWatched",
    "moviesWatched",
    "watched",
  ]);
});

test("bug reports name the WebView engine, not the raw user agent or window size", async () => {
  const bug = await import("../src/lib/bug-report");
  const winUa =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86";
  assert.equal(bug.webviewEngine(winUa), "Edge/131");
  assert.equal(
    bug.webviewEngine(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko)",
    ),
    "WebKit",
  );
  assert.equal(bug.webviewEngine(""), "");
  assert.equal(
    bug.webviewEngine(
      "Mozilla/5.0 (Linux; Android 13; SM-T870 Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Safari/537.36",
    ),
    "Chrome/131",
    "Android WebView: engine and major only, no Android version or device model",
  );
  const sent: FormData[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit = {}) => {
    sent.push(init.body as FormData);
    return new Response(JSON.stringify({ id: "r1" }), { status: 200 });
  }) as typeof fetch;
  try {
    const diag = await bug.collectDiagnostics({
      playerEngine: "mpv",
      region: "US",
      hasTmdb: false,
      hasRpdb: false,
      hasTrakt: false,
      hasStremio: false,
      debridCount: 0,
      addonCount: 0,
      iptvCount: 0,
    });
    await bug.submitBugReport(
      {
        summary: "Something broke",
        severity: "normal",
        steps: "",
        expected: "",
        actual: "",
        reporterName: "",
        reporterGithub: "",
        reporterContact: "",
        consentCredit: false,
        files: [],
      },
      diag,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
  const form = sent.at(-1)!;
  assert.deepEqual([...new Set(form.keys())].sort(), [
    "actual",
    "app_version",
    "consent_credit",
    "diagnostics",
    "expected",
    "locale",
    "os",
    "os_version",
    "reporter_contact",
    "reporter_github",
    "reporter_name",
    "severity",
    "steps",
    "summary",
    "ua",
  ]);
  assert.equal(form.get("ua"), bug.webviewEngine(navigator.userAgent));
  assert.ok(!String(form.get("ua")).includes("Mozilla"), "never the full user agent");
});

test("live watching shares what the profile card shows, not when the session began", async (t) => {
  const { hookHarness } = await import("./helpers/hook-harness.ts");
  const patches: Array<Record<string, unknown>> = [];
  let feed: ((s: unknown) => void) | null = null;
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const timers = { setTimeout, clearTimeout, setInterval, clearInterval };
  Object.assign(globalThis, { window: timers });
  const share = hookHarness("src/lib/social/watch-presence.ts", "useWatchShare", {
    "@/lib/discord/presence": {
      subscribeActivity: (fn: (s: unknown) => void) => {
        feed = fn;
        return () => (feed = null);
      },
    },
    "./client": {
      socialPatch: async (_path: string, body: Record<string, unknown>) => void patches.push(body),
    },
    "@/lib/theme-auth": { currentAuthor: () => ({ id: "u", handle: "h" }) },
    "@/lib/settings": { useSettings: () => ({ settings: { shareWatchPresence: true } }) },
    "./watch-sharing": { useSharesWatchActivity: () => true },
  });
  try {
    share.render();
    feed!({
      party: null,
      playback: {
        title: "Some Show",
        metaId: "tt1",
        metaType: "series",
        subtitle: "S1 E2",
        posterUrl: "https://img.example/p.jpg",
        paused: false,
        durationSec: 1500,
        positionSec: 300,
      },
    });
    t.mock.timers.tick(3000);
    const watching = patches.at(-1)?.watching as Record<string, unknown>;
    assert.ok(watching, "a payload was sent");
    assert.deepEqual(
      Object.keys(watching)
        .filter((k) => watching[k] !== undefined)
        .sort(),
      [
        "durationSec",
        "kind",
        "metaId",
        "metaType",
        "positionAt",
        "positionSec",
        "posterUrl",
        "sub",
        "title",
      ],
    );
  } finally {
    share.unmount();
    delete (globalThis as { window?: unknown }).window;
  }
});

test("the Simkl card publishes its last-watched time cut to the hour", async () => {
  const { simklPublishSnapshot } = await import("../src/views/profile/use-simkl-card");
  const profile = {
    userId: 7,
    displayName: "Ann",
    avatarUrl: null,
    joinedAt: "2020-01-01T00:00:00Z",
    bio: "private bio",
    location: "Athens",
    gender: null,
    accountType: "free",
    profileUrl: "https://simkl.com/ann",
  };
  const stats = {
    moviesCompleted: 3,
    showsCompleted: 2,
    totalCompleted: 5,
    lastWatchedAt: "2026-12-08T17:43:21.456Z",
  };
  const snap = simklPublishSnapshot(
    { kind: "ready", profile, stats: { kind: "ready", stats } } as Parameters<
      typeof simklPublishSnapshot
    >[0],
    "ann",
  );
  assert.equal(snap?.stats?.lastWatchedAt, "2026-12-08T17:00:00.000Z");
  assert.deepEqual(Object.keys(snap ?? {}).sort(), [
    "accountType",
    "avatar",
    "displayName",
    "profileUrl",
    "stats",
    "username",
  ]);
  assert.equal(simklPublishSnapshot({ kind: "disconnected" }, null), null);
  assert.equal(simklPublishSnapshot({ kind: "loading" }, "ann"), undefined);
  type State = Parameters<typeof simklPublishSnapshot>[0];
  assert.equal(
    simklPublishSnapshot({ kind: "ready", profile, stats: { kind: "loading" } } as State, "ann"),
    undefined,
    "loading stats publish nothing yet",
  );
  const kept = { ...stats, lastWatchedAt: "2026-12-08T16:00:00.000Z" };
  const failed = simklPublishSnapshot(
    { kind: "ready", profile, stats: { kind: "unavailable" } } as State,
    "ann",
    { ...snap!, stats: { ...kept, lastWatchedAt: "2026-12-08T16:43:21.456Z" } },
  );
  const anonymous = simklPublishSnapshot(
    { kind: "ready", profile, stats: { kind: "unavailable" } } as State,
    null,
    { ...snap!, username: null, stats: kept },
  );
  assert.equal(anonymous?.stats, null);
  assert.deepEqual(failed?.stats, kept, "a failed stats call keeps the published counts");
  const switched = simklPublishSnapshot(
    { kind: "ready", profile, stats: { kind: "unavailable" } } as State,
    "bob",
    { ...snap!, stats: kept },
  );
  assert.equal(switched?.stats, null, "another Simkl account's counts are not republished");
  const exact = simklPublishSnapshot(
    { kind: "ready", profile, stats: { kind: "unavailable" } } as State,
    "ann",
    { ...snap!, stats },
  );
  assert.equal(
    exact?.stats?.lastWatchedAt,
    "2026-12-08T17:00:00.000Z",
    "an exact time published before is cut to the hour when kept",
  );
  const unnamed = simklPublishSnapshot(
    { kind: "ready", profile, stats: { kind: "unavailable" } } as State,
    null,
    { ...snap!, username: null, stats: kept },
  );
  assert.equal(unnamed?.stats, null, "without a username the counts may be another account's");
});

test("the owner's Simkl card keeps the published counts when its stats call fails", async () => {
  const { readFileSync } = await import("node:fs");
  const ts = (await import("typescript")).default;
  const source = readFileSync(
    new URL("../src/views/profile/simkl-card.tsx", import.meta.url),
    "utf8",
  );
  const tree = ts.createSourceFile("simkl-card.tsx", source, ts.ScriptTarget.Latest, true);
  const fn = tree.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "SimklCard",
  )!;
  const code = ts.transpileModule(fn.getText(tree), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  const { simklPublishSnapshot } = await import("../src/views/profile/use-simkl-card");
  const pushed: unknown[] = [];
  const controller = {
    state: {
      kind: "ready",
      profile: {
        userId: 7,
        displayName: "Ann",
        avatarUrl: null,
        joinedAt: null,
        bio: null,
        location: null,
        gender: null,
        accountType: "free",
        profileUrl: null,
      },
      stats: { kind: "unavailable" },
    },
    username: "ann",
    reload: () => {},
  };
  const exports: { SimklCard?: (props: unknown) => unknown } = {};
  const scope: Record<string, unknown> = {
    React: { createElement: () => null, Fragment: "Fragment" },
    useT: () => (key: string) => key,
    useView: () => ({ openSettings: () => {} }),
    useState: (initial: unknown) => [initial, () => {}],
    useRef: (initial: unknown) => ({ current: initial }),
    useEffect: (run: () => void) => run(),
    useSimklCard: () => controller,
    simklPublishSnapshot,
    socialPatch: (_path: string, body: { simkl: unknown }) => {
      pushed.push(body.simkl);
      return Promise.resolve();
    },
    exports,
  };
  // Components and class names only need to exist; createElement ignores them.
  const tags = ["PublishedSimklCard", "CENTERED", "SimklMark", "Link2", "RefreshCw", "Settings2"];
  for (const name of [...tags, "Identity", "StatsSkeleton", "StatsRow", "SimklDeviceModal"])
    scope[name] = name;
  new Function(...Object.keys(scope), code)(...Object.values(scope));
  const published = {
    username: "ann",
    displayName: "Ann",
    avatar: null,
    profileUrl: null,
    accountType: "free",
    stats: {
      moviesCompleted: 3,
      showsCompleted: 2,
      totalCompleted: 5,
      lastWatchedAt: "2026-12-08T16:00:00.000Z",
    },
  };
  exports.SimklCard!({ isOwner: true, published });
  assert.equal(pushed.length, 1);
  assert.deepEqual((pushed[0] as typeof published).stats, published.stats);
});

test("the visitor card preserves the current hour and uses the recent label", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-08T17:05:00Z") });
  const { readFileSync } = await import("node:fs");
  const ts = (await import("typescript")).default;
  const source = readFileSync(
    new URL("../src/views/profile/simkl-card.tsx", import.meta.url),
    "utf8",
  );
  const tree = ts.createSourceFile("simkl-card.tsx", source, ts.ScriptTarget.Latest, true);
  const functions = tree.statements
    .filter(
      (node) =>
        ts.isFunctionDeclaration(node) &&
        (node.name?.text === "PublishedSimklCard" || node.name?.text === "Identity"),
    )
    .map((node) => node.getText(tree))
    .join("\n");
  const code = ts.transpileModule(functions, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  const { visitorLastWatched } = await import("../src/lib/simkl/profile");
  const shown: Array<string | null> = [];
  const labels: string[] = [];
  const React = {
    createElement: (type: unknown, props: Record<string, unknown> | null) => {
      if (typeof type === "function" && type.name === "Identity") {
        shown.push(props?.lastWatchedAt as string | null);
        type(props);
      }
      return null;
    },
  };
  const exports: { PublishedSimklCard?: (props: unknown) => unknown } = {};
  new Function(
    "React",
    "useT",
    "visitorLastWatched",
    "Avatar",
    "ExternalLink",
    "StatsRow",
    "SimklMark",
    "exports",
    code + "\nexports.PublishedSimklCard = PublishedSimklCard;",
  )(
    React,
    () => (key: string) => {
      labels.push(key);
      return key;
    },
    visitorLastWatched,
    "Avatar",
    "ExternalLink",
    "StatsRow",
    "SimklMark",
    exports,
  );
  // The start of the current hour is always under an hour old, at any minute of the hour.
  const thisHour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000);
  exports.PublishedSimklCard!({
    published: {
      username: "ann",
      displayName: "Ann",
      avatar: null,
      profileUrl: null,
      accountType: null,
      stats: {
        moviesCompleted: 1,
        showsCompleted: 1,
        totalCompleted: 2,
        lastWatchedAt: thisHour.toISOString(),
      },
    },
  });
  assert.equal(shown.length, 1);
  assert.equal(shown[0], thisHour.toISOString());
  assert.ok(labels.includes("profile.simkl.recent"));
});

test("the published Simkl last-watched time is cut to the hour", async () => {
  const { publishedLastWatched, visitorLastWatched } = await import("../src/lib/simkl/profile");
  assert.equal(publishedLastWatched("2026-12-08T17:43:21.456Z"), "2026-12-08T17:00:00.000Z");
  assert.equal(publishedLastWatched(null), null);
  assert.equal(publishedLastWatched("not a date"), null);
  assert.equal(visitorLastWatched("2026-12-08T17:44:59.999Z"), "2026-12-08T17:00:00.000Z");
});

test("account secrets travel only in the exact POST bodies the identity service reads", async (t) => {
  const { grant, home, pull, tick } = await import("./helpers/account-secret-device.ts");
  const { pc, tv, log } = home(t);
  tv.stop();
  pc.signIn("one-key");
  pc.stores.trakt.setSession({ ...grant("trakt"), email: "omit", password: "omit" });
  pc.stores.mal.setSession(grant("mal"));
  pc.stores.anilist.setSession({
    accessToken: "token",
    userName: "one",
    userId: 1,
    createdAt: 1,
    expiresAt: Date.now() + 50000,
  });
  pc.stores.simkl.setSession({ accessToken: "token", username: "one" });
  pc.settings.rdKey = "example";
  await tick();
  await pc.sync.setSecretSwitch("paid", true);
  await tick();
  await pc.renew("trakt", async () => grant("trakt", "replacement"));
  pc.state.removed.push({ syncId: "s_one" });
  await pull();
  await pc.sync.setSecretSwitch("signIns", false);
  await tick();

  const shapes: Record<string, string> = {
    "stremio/sessions/read": "",
    "stremio/sessions/save": "authKey onlyIfEmpty profile",
    "stremio/sessions/remove": "profile",
    "stremio/sessions/switch": "on",
    "paid-keys/read": "",
    "paid-keys/save": "fields profile",
    "paid-keys/remove": "profile",
    "paid-keys/switch": "on",
    "trackers/read": "",
    "trackers/save": "lease profile revision service session",
    "trackers/remove": "profile service",
    "trackers/claim": "profile revision service",
    "trackers/release": "lease profile service",
  };
  const sessions: Record<string, string> = {
    trakt: "accessToken createdAt expiresIn refreshToken username",
    mal: "accessToken createdAt expiresAt refreshToken userName",
    simkl: "accessToken username",
    anilist: "accessToken createdAt expiresAt userId userName",
  };
  const seen = new Set<string>();
  const trackers = new Set<string>();
  const names = (body: object) => Object.keys(body).sort().join(" ");
  for (const { method, cache, group, action, body } of log) {
    const route = group + "/" + action;
    assert.equal(method, "POST");
    assert.equal(cache, "no-store");
    assert.equal(names(body), shapes[route], route);
    seen.add(route);
    if (body.session) {
      assert.equal(names(body.session), sessions[body.service]);
      trackers.add(body.service);
    }
    if (body.fields) {
      assert.equal(names(body.fields), "rdKey");
      assert.equal(names(body.fields.rdKey), "revision value");
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(shapes)));
  assert.deepEqual(trackers, new Set(Object.keys(sessions)));
});

test("paid keys, TVDB PIN and service tokens are scrubbed even in a sealed-store request", async () => {
  const { PAID_FIELDS } = await import("../src/lib/settings-sync/scopes.ts");
  const { scrubText } = await import("../src/lib/diagnostics/scrub");
  const { collectRedactionValues } = await import("../src/lib/diagnostics/collect-runtime");
  for (const field of [...PAID_FIELDS, "authKey", "accessToken", "refreshToken"]) {
    assert.ok(!scrubText(JSON.stringify({ [field]: "sample1" })).includes("sample1"), field);
    if (PAID_FIELDS.includes(field as never)) {
      const fields = { [field]: { value: "sample1", revision: 33 } };
      assert.ok(!scrubText(JSON.stringify(fields)).includes("sample1"), field);
    }
  }
  store.set("harbor.settings-secrets.v1.shared", JSON.stringify({ tvdbPin: "2814" }));
  try {
    assert.equal(scrubText("PIN 2814", collectRedactionValues()), "PIN [REDACTED]");
  } finally {
    store.delete("harbor.settings-secrets.v1.shared");
  }
});
