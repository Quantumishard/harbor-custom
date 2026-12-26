import { emitListToast } from "@/components/lists/list-toast";
import { AnotherListener, musicLibraryName } from "@/lib/music/whose-library";

/**
 * Work that ends in the music library of who began it, however long it waits. With somebody else
 * there it stops and says so, since the page it was begun on is gone by then.
 */
export async function forWhoBegan<T>(work: (whose: string | null) => Promise<T>): Promise<T> {
  const whose = musicLibraryName();
  try {
    return await work(whose);
  } catch (error) {
    if (musicLibraryName() !== whose) emitListToast(new AnotherListener().message, "error");
    throw error;
  }
}
