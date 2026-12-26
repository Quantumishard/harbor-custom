import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
function load(file, deps) {
  const api = {};
  const source = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  new Function("require", "exports", source)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  return api;
}
test("avatar upload preserves legacy URLs, requires save, retains photo on failure and discards account changes", async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const revoked = [];
  const create = URL.createObjectURL,
    revoke = URL.revokeObjectURL;
  URL.createObjectURL = () => "blob:preview";
  URL.revokeObjectURL = (url) => revoked.push(url);
  let scope = 0,
    profile = "a",
    failure = false,
    pending,
    resolve;
  const writes = [],
    uploads = [],
    saved = [];
  const { ProfileMedia } = load("../src/views/profile/profile-media.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": { Camera: () => null, Trash2: () => null },
    "@/lib/i18n": { useT: () => (x) => x },
    "@/lib/profiles": {
      useProfiles: () => ({
        activeProfile: { id: profile },
        updateProfile: (...args) => writes.push(args),
      }),
    },
    "@/lib/social/avatar": {
      uploadAvatar: async (blob) => {
        uploads.push(blob);
        if (failure) throw Error("Upload failed");
        if (pending) await pending;
        return { avatarUrl: "https://harbor/photo.webp" };
      },
      removeAvatar: async () => ({}),
    },
    "@/lib/social/avatar-image": { fileToAvatarWebp: async () => new Blob(["image"]) },
    "@/lib/account/avatar-sync": { markAvatarSynced: () => {} },
    "@/lib/theme-auth": {
      currentAuthor: () => ({ avatar: "https://old/avatar.png" }),
      captureSessionScope: () => {
        const n = scope;
        return () => n === scope;
      },
    },
    "./profile-bits": { Avatar: ({ src }) => React.createElement("img", { src, alt: "Photo" }) },
  });
  const root = createRoot(document.getElementById("root"));
  const render = async () =>
    React.act(async () =>
      root.render(
        React.createElement(ProfileMedia, {
          summary: { handle: profile, avatarUrl: "https://old/avatar.png" },
          onSaved: (next) => saved.push(next),
        }),
      ),
    );
  const click = async (label) =>
    React.act(async () =>
      [...document.querySelectorAll("button")].find((b) => b.textContent === label).click(),
    );
  const select = async () => {
    const input = document.querySelector('input[type="file"]');
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [new File(["image"], "photo.png", { type: "image/png" })],
    });
    await React.act(async () =>
      input.dispatchEvent(new dom.window.Event("change", { bubbles: true })),
    );
  };
  try {
    await render();
    assert.equal(document.querySelector("img").src, "https://old/avatar.png");
    assert.equal(uploads.length, 0);
    await select();
    assert.equal(document.querySelector("img").src, "blob:preview");
    assert.equal(uploads.length, 0);
    await click("Cancel");
    assert.equal(document.querySelector("img").src, "https://old/avatar.png");
    assert.ok(revoked.includes("blob:preview"));
    await select();
    failure = true;
    await click("Save photo");
    assert.equal(writes.length, 0);
    assert.equal(saved.length, 0);
    assert.equal(document.querySelector('[role="alert"]').textContent, "Upload failed");
    await click("Cancel");
    assert.equal(document.querySelector("img").src, "https://old/avatar.png");
    failure = false;
    await select();
    await click("Save photo");
    assert.equal(saved[0].avatarUrl, "https://harbor/photo.webp");
    assert.deepEqual(writes, [["a", { avatar: "https://harbor/photo.webp" }]]);
    assert.equal(document.querySelector("img").src, "https://harbor/photo.webp");
    await select();
    pending = new Promise((r) => {
      resolve = r;
    });
    await click("Save photo");
    scope++;
    profile = "b";
    await render();
    await React.act(async () => resolve());
    assert.equal(saved.length, 1);
    assert.equal(document.querySelector("img").src, "https://old/avatar.png");
  } finally {
    await React.act(async () => root.unmount());
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
    dom.window.close();
  }
});
test("avatar transport applies uploaded URL only to the initiating account", async () => {
  const original = globalThis.fetch;
  const applied = [];
  let scope = 0,
    resolve;
  const { uploadAvatar } = load("../src/lib/social/avatar.ts", {
    "@/lib/config/endpoints": { HARBOR_API_BASE: "https://harbor.test" },
    "@/lib/theme-auth": {
      authToken: () => "fake",
      captureSessionScope: () => {
        const n = scope;
        return () => n === scope;
      },
      applyAvatarUrl: (url) => applied.push(url),
    },
  });
  try {
    globalThis.fetch = async (url, options) => {
      assert.match(url, /\/social\/profile\/avatar$/);
      assert.equal(options.body.get("avatar").type, "image/webp");
      return new Promise((r) => {
        resolve = r;
      });
    };
    const task = uploadAvatar(new Blob(["image"], { type: "image/webp" }));
    scope++;
    resolve(new Response(JSON.stringify({ avatarUrl: "https://harbor/photo.webp" })));
    await assert.rejects(task, /Account changed/);
    assert.deepEqual(applied, []);
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "bad_image" }), { status: 400 });
    await assert.rejects(uploadAvatar(new Blob()), /bad_image/);
    assert.deepEqual(applied, []);
  } finally {
    globalThis.fetch = original;
  }
});
