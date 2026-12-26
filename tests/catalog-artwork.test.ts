import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness";

function harness(webos: boolean) {
  const requests = new Set<string>();
  const mocks = {
    "@/lib/platform": { isWebOsTv: () => webos, isTvBuild: () => webos },
    "@/lib/scene/artwork-queue": {
      enqueueArtwork(_image: unknown, src: string) {
        requests.add(src);
        return () => requests.delete(src);
      },
    },
    "react/jsx-runtime": { jsx: (_type: string, props: object) => props },
  };
  const component = "src/components/catalog-artwork.tsx";
  return {
    requests,
    image: hookHarness(component, "CatalogArtworkImage", mocks),
    observer: hookHarness(component, "catalogLookahead", mocks),
  };
}

test("webOS shelf images share queue slots and release them on recycling", () => {
  const { requests, image, observer } = harness(true);
  const root = {};
  assert.equal(observer.render({ closest: () => root }, "250px").root, root);
  assert.deepEqual(observer.render({ closest: () => null }, "250px"), { rootMargin: "250px" });
  const props = { src: "poster", loading: "lazy" };
  const first = image.render(props);
  assert.equal(first.src, undefined);
  assert.equal(first.loading, "eager");
  const cleanup = first.ref({});
  assert.equal(image.render({ ...props, alt: "updated" }).ref, first.ref);
  assert.deepEqual([...requests], ["poster"]);
  cleanup();
  assert.equal(requests.size, 0);
});

test("native shelf images keep their requested loading behavior", () => {
  const { image, observer } = harness(false);
  assert.deepEqual(observer.render({}, "200px 0px"), { rootMargin: "200px 0px" });
  const props = { src: "logo", loading: "lazy" };
  const output = image.render(props);
  assert.equal(output.src, props.src);
  assert.equal(output.loading, props.loading);
  assert.equal(output.ref, undefined);
});
