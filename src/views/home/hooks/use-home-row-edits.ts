import { useCallback } from "react";
import { updateSourceFolder, type SourceRow } from "@/lib/custom-sources";
import { useSettings } from "@/lib/settings";
import {
  addListRow,
  isPinnedRow,
  movePinnedRow,
  moveShownRow,
  pinnedSpot,
  renameRow,
  toggleAddonNames,
  toggleCwTop,
  toggleHeroSource,
  togglePlayButtonSquare,
  toggleRowHidden,
  toggleRowNumerals,
  toggleSecondaryMoreInfo,
  type HomeRowCustomization,
} from "@/lib/home-customization";
import type { HomeRow } from "@/views/home/home-types";

type HomeRowEditsInput = {
  /** Rows on Home for a while, such as a seasonal event's, which lead a saved order. */
  leadRows: HomeRow[];
  /** The rows "Customize home" lists, hidden ones included, in the order it shows them. */
  rows: HomeRow[];
  phone: boolean;
  /** Pinned blocks still in their own spot above the rows. */
  unmoved: string[];
};

/** The edits of "Customize home": each starts from the stored rows, never the order Home shows. */
export function useHomeRowEdits({ leadRows, rows, phone, unmoved }: HomeRowEditsInput) {
  const { settings, update } = useSettings();
  const saved = settings.homeRows;
  const save = useCallback((next: HomeRowCustomization) => update({ homeRows: next }), [update]);
  const handleMove = useCallback(
    (key: string, delta: -1 | 1) =>
      save(
        isPinnedRow(key)
          ? movePinnedRow(saved, leadRows, rows, key, delta, pinnedSpot(key, phone), unmoved)
          : moveShownRow(saved, leadRows, rows, key, delta),
      ),
    [saved, leadRows, rows, phone, unmoved, save],
  );
  const handleToggleHidden = useCallback(
    (key: string) => save(toggleRowHidden(saved, key)),
    [saved, save],
  );
  const handleRename = useCallback(
    (key: string, label: string) => save(renameRow(saved, key, label)),
    [saved, save],
  );
  const handleToggleNumerals = useCallback(
    (key: string) => save(toggleRowNumerals(saved, key)),
    [saved, save],
  );
  const handleToggleHero = useCallback(
    (key: string) => save(toggleHeroSource(saved, key)),
    [saved, save],
  );
  const handleAddListRow = useCallback(
    (listId: string) => save(addListRow(saved, listId)),
    [saved, save],
  );
  const handleTogglePlaySquare = useCallback(
    () => save(togglePlayButtonSquare(saved)),
    [saved, save],
  );
  const handleToggleMoreInfo = useCallback(
    () => save(toggleSecondaryMoreInfo(saved)),
    [saved, save],
  );
  const handleToggleCwTop = useCallback(() => save(toggleCwTop(saved)), [saved, save]);
  const handleToggleAddonNames = useCallback(() => save(toggleAddonNames(saved)), [saved, save]);

  const handleSaveCustomSources = useCallback(
    (newSources: SourceRow[]) => {
      const existing = saved.customSources || [];
      const next = [...existing];
      for (const ns of newSources) {
        const idx = next.findIndex((s) => s.id === ns.id);
        if (idx >= 0) {
          next[idx] = ns;
        } else {
          next.push(ns);
        }
      }
      save({ ...saved, customSources: next });
    },
    [saved, save],
  );

  const handleDeleteCustomSource = useCallback(
    (key: string) => {
      const id = key.replace(/^source-/, "");
      save({
        ...saved,
        customSources: (saved.customSources || []).filter((sr) => sr.id !== id),
      });
    },
    [saved, save],
  );

  const handleEditFolderImages = useCallback(
    (
      sourceId: string,
      folderId: string,
      coverImageUrl: string,
      focusGifUrl: string,
      layout?: "CLASSIC" | "GRID",
    ) => {
      save({
        ...saved,
        customSources: updateSourceFolder(saved.customSources || [], sourceId, folderId, {
          coverImageUrl: coverImageUrl || null,
          focusGifUrl: focusGifUrl || null,
          layout,
        }),
      });
    },
    [saved, save],
  );

  return {
    handleMove,
    handleToggleHidden,
    handleRename,
    handleToggleNumerals,
    handleToggleHero,
    handleAddListRow,
    handleTogglePlaySquare,
    handleToggleMoreInfo,
    handleToggleCwTop,
    handleToggleAddonNames,
    handleSaveCustomSources,
    handleDeleteCustomSource,
    handleEditFolderImages,
  };
}
