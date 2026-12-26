import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { BookFlip, type BookApi } from "./book-view";
import { buildBookLeaves, bookLeafForPage, bookPagesForLeaf } from "@/lib/manga/book-spread-layout";
import { registerBookLeafImages } from "./book-leaf-images";
import { ReaderLoading } from "./reader-states";

type Props = ComponentProps<typeof BookFlip> & { groups: number[][]; widePages: number[] };

export function SmartBookFlip({ groups, widePages, ...props }: Props) {
  const { pages, rtl, pageHeaders, pageOverrides, resumePage, onProgress, onReady, cropBorders } =
    props;
  const signature = JSON.stringify([groups, widePages, rtl]);
  const leaves = useMemo(() => {
    const [g, w, r] = JSON.parse(signature) as [number[][], number[], boolean];
    return buildBookLeaves(g, w, r);
  }, [signature]);
  const [registered, setRegistered] = useState<{
    leaves: typeof leaves;
    pages: string[];
    textures: ReturnType<typeof registerBookLeafImages>;
    start: number;
  } | null>(null);
  const lastPage = useRef(resumePage);
  useLayoutEffect(() => {
    const textures = registerBookLeafImages(leaves, pages, pageHeaders, 1.4, cropBorders);
    setRegistered({ leaves, pages, textures, start: bookLeafForPage(leaves, lastPage.current) });
    return () => textures.dispose();
  }, [leaves, pages, pageHeaders, cropBorders]);
  if (!registered || registered.leaves !== leaves || registered.pages !== pages)
    return <ReaderLoading />;
  const { textures } = registered;
  const mappedOverrides = pageOverrides?.length
    ? leaves.map((leaf, i) => {
        const src = leaf.page == null ? null : pageOverrides[leaf.page];
        return src ? JSON.stringify([i, src]) : null;
      })
    : undefined;
  return (
    <BookFlip
      {...props}
      pages={textures.urls}
      pageHeaders={undefined}
      pageAspectRatio={1.4}
      mappedLeaves
      resumePage={registered.start + 1}
      pageOverrides={mappedOverrides}
      decodeOverride={async (key) => {
        const [i, src] = JSON.parse(key) as [number, string];
        return textures.draw(i, src);
      }}
      onProgress={(physical) => {
        const group = bookPagesForLeaf(leaves, physical);
        if (!group.length) return;
        lastPage.current = group[0];
        onProgress(group[0], group.map((p) => p + 1).join("-"));
      }}
      onReady={(api: BookApi) =>
        onReady?.({
          ...api,
          goToPage: (page) => api.goToPage(bookLeafForPage(leaves, page - 1) + 2),
        })
      }
    />
  );
}
