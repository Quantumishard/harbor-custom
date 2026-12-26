import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { isLocalNetworkUrl } from "../src/lib/local-network.ts";

function loadLocal(calls: Array<{ url: string; allowLocalNetwork: boolean | undefined }>) {
  const source = readFileSync("src/lib/safe-fetch.ts", "utf8");
  const ast = ts.createSourceFile("safe-fetch.ts", source, ts.ScriptTarget.Latest, true);
  const wanted = ["urlOf", "withDeadline", "HARBOR_FETCH_DEADLINE_MS", "safeFetchLocal"];
  const picked = ast.statements.filter(
    (node) =>
      (ts.isFunctionDeclaration(node) && wanted.includes(node.name?.text ?? "")) ||
      (ts.isVariableStatement(node) &&
        node.declarationList.declarations.some((d) => wanted.includes(d.name.getText(ast)))),
  );
  assert.equal(picked.length, 4);
  const code = ts
    .transpileModule(picked.map((node) => node.getText(ast)).join("\n"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    })
    .outputText.replace(/^export /gm, "");
  const scope = {
    isTauri: true,
    isBlockedUrl: () => false,
    noteBlocked: () => {},
    TrackerBlockedError: Error,
    isLocalNetworkUrl,
    materializeRequest: async (input: Request) => ({ url: input.url, init: {} }),
    webStringFetch: () => Promise.reject(new Error("web path")),
    tauriHarborFetch: async (
      url: string,
      _init: unknown,
      _type: unknown,
      _timeout: unknown,
      _max: unknown,
      allowLocalNetwork?: boolean,
    ) => {
      calls.push({ url, allowLocalNetwork });
      return new Response("ok");
    },
  };
  return new Function(...Object.keys(scope), `${code}; return safeFetchLocal;`)(
    ...Object.values(scope),
  ) as (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

test("safeFetchLocal grants local-network access only to requests that target it", async () => {
  const calls: Array<{ url: string; allowLocalNetwork: boolean | undefined }> = [];
  const local = loadLocal(calls);
  await local("http://127.0.0.1:4567/api/graphql");
  await local(new URL("http://localhost:8080/manifest.json"));
  await local("https://addon.example.com/manifest.json");
  await local(new Request("https://addon.example.com/stream/movie/tt1.json"));
  assert.deepEqual(
    calls.map((call) => call.allowLocalNetwork),
    [true, true, false, false],
  );
});
