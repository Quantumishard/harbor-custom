import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const nothing = () => null;

/** The folder's name in the button, each time the page is opened. */
async function visits(answers: Array<() => Promise<string>>, count: number) {
  let asked = 0;
  const seen: string[] = [];
  const { SaveLocationChip } = evaluateModule("src/views/downloads/save-location.tsx", {
    "@tauri-apps/api/path": { downloadDir: () => answers[Math.min(asked++, answers.length - 1)]() },
    "@tauri-apps/plugin-dialog": { open: nothing },
    "@tauri-apps/plugin-opener": { revealItemInDir: nothing },
    "lucide-react": { ChevronDown: nothing, FolderOpen: nothing, RotateCcw: nothing },
    "@/lib/settings": { useSettings: () => ({ settings: { downloadDir: "" }, update: nothing }) },
    "@/lib/i18n": { useT: () => (words: string) => words },
    "@/views/settings/shared": { ToggleRow: nothing },
  });
  await withDomPage(async ({ document, render }) => {
    for (let i = 0; i < count; i++) {
      await render(<SaveLocationChip />);
      seen.push(document.querySelector("button")!.title);
      await render(<i />);
    }
  });
  return { seen, asked };
}

const folder = async () => "C:/Films";
const refused = async () => {
  throw new Error("not yet");
};

test("the folder is asked for once, before the page opens", async () => {
  assert.deepEqual(await visits([folder], 3), { seen: Array(3).fill("C:/Films"), asked: 1 });
});

test("a question that failed is asked again", async () => {
  const { seen } = await visits([refused, folder], 2);
  assert.deepEqual(seen, ["C:/Films", "C:/Films"]);
});
