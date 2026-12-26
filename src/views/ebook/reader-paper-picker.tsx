import { Moon, Sun, SunDim } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { EBookReaderPrefs } from "@/lib/ebook/reader-state";
import { READER_PAPER_LABEL } from "@/lib/reader-paper";

type Paper = EBookReaderPrefs["background"];

// The words are only read out, so each paper needs an icon of its own to be told apart.
const PAPERS = [
  { background: "dark", Icon: Moon },
  { background: "dim", Icon: SunDim },
  { background: "light", Icon: Sun },
] as const;

export function ReaderPaperPicker({
  value,
  edge,
  onChange,
}: {
  value: Paper;
  edge: string;
  onChange: (background: Paper) => void;
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-3 gap-2">
      {PAPERS.map(({ background, Icon }) => (
        <button
          key={background}
          aria-label={t(READER_PAPER_LABEL[background])}
          onClick={() => onChange(background)}
          className={`grid h-12 place-items-center rounded-xl border capitalize ${value === background ? "border-accent text-accent" : ""}`}
          style={{ borderColor: value === background ? undefined : edge }}
        >
          <Icon size={18} />
        </button>
      ))}
    </div>
  );
}
