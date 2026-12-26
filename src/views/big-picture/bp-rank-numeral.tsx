import { RankNumeral } from "@/components/rank-numeral";
import { bpBoxCss, type BpArtBox } from "./bp-art";

/**
 * The 1-based position drawn behind a shape="rank" cell.
 *
 * Sized off the same clamp as the cell, where desktop uses 100cqw. Big Picture
 * has no container queries anywhere else, and a Fire TV WebView old enough to
 * not know cqw drops the whole font-size declaration with no other symptom: the
 * numeral would render at inherited body size and read as a layout bug.
 */
export function BpRankNumeral({ rank, box }: { rank: number; box: BpArtBox }) {
  return <RankNumeral picture rank={rank} cell={bpBoxCss(box)} />;
}
