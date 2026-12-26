import { externalKeyComparison } from "./key-price-data";

export type KeyShopKind = "keys" | "marketplace" | "retailer" | "comparison";
export type KeyShop = {
  id: string;
  name: string;
  alias?: string;
  kind: KeyShopKind;
  products: "keys" | "accounts" | "mixed" | "compare";
  url: string;
  /** Search page address, ending where the game's name goes. */
  search?: string;
  logo?: string;
};

// Navigation only: membership is not a price, availability or seller-quality claim.
// Sources and original site marks: docs/games/KEY-SHOPS.md.
export const KEY_SHOPS: readonly KeyShop[] = [
  {
    id: "eneba",
    name: "Eneba",
    kind: "keys",
    products: "keys",
    url: "https://www.eneba.com/",
    search: "https://www.eneba.com/store/all?text=",
    logo: "eneba.png",
  },
  {
    id: "kinguin",
    name: "Kinguin",
    kind: "keys",
    products: "mixed",
    url: "https://www.kinguin.net/",
    search: "https://www.kinguin.net/listing?phrase=",
    logo: "kinguin.png",
  },
  {
    id: "g2a",
    name: "G2A",
    kind: "keys",
    products: "mixed",
    url: "https://www.g2a.com/",
    search: "https://www.g2a.com/search?query=",
  },
  {
    id: "gamivo",
    name: "GAMIVO",
    kind: "keys",
    products: "keys",
    url: "https://www.gamivo.com/",
    search: "https://www.gamivo.com/search/",
  },
  {
    id: "instant",
    name: "Instant Gaming",
    kind: "keys",
    products: "keys",
    url: "https://www.instant-gaming.com/en/",
    search: "https://www.instant-gaming.com/en/search/?q=",
    logo: "instant.png",
  },
  {
    id: "loaded",
    name: "Loaded",
    alias: "CDKeys",
    kind: "keys",
    products: "keys",
    url: "https://www.loaded.com/",
    search: "https://www.loaded.com/catalogsearch/result?q=",
  },
  {
    id: "g2g",
    name: "G2G",
    kind: "marketplace",
    products: "mixed",
    url: "https://www.g2g.com/",
    search: "https://www.g2g.com/search?q=",
    logo: "g2g.png",
  },
  {
    id: "eldorado",
    name: "Eldorado.gg",
    kind: "marketplace",
    products: "mixed",
    url: "https://www.eldorado.gg/cd-keys/v/283",
    logo: "eldorado.png",
  },
  {
    id: "lzt",
    name: "LZT Market",
    alias: "lztmarket Lolzteam",
    kind: "marketplace",
    products: "accounts",
    url: "https://lzt.market/",
  },
  {
    id: "fanatical",
    name: "Fanatical",
    kind: "retailer",
    products: "keys",
    url: "https://www.fanatical.com/",
    search: "https://www.fanatical.com/en/search?search=",
    logo: "fanatical.png",
  },
  {
    id: "humble",
    name: "Humble Store",
    kind: "retailer",
    products: "keys",
    url: "https://www.humblebundle.com/store",
    search: "https://www.humblebundle.com/store/search?search=",
    logo: "humble.png",
  },
  {
    id: "gmg",
    name: "Green Man Gaming",
    kind: "retailer",
    products: "keys",
    url: "https://www.greenmangaming.com/",
    search: "https://www.greenmangaming.com/search?query=",
    logo: "gmg.ico",
  },
  {
    id: "gamesplanet",
    name: "Gamesplanet",
    kind: "retailer",
    products: "keys",
    url: "https://us.gamesplanet.com/",
    search: "https://us.gamesplanet.com/search?query=",
    logo: "gamesplanet.svg",
  },
  {
    id: "allkeyshop",
    name: "AllKeyShop",
    kind: "comparison",
    products: "compare",
    url: "https://www.allkeyshop.com/blog/",
    search: "https://www.allkeyshop.com/blog/products/?search_name=",
    logo: "allkeyshop.png",
  },
  { id: "gg", name: "GG.deals", kind: "comparison", products: "compare", url: "https://gg.deals/" },
  {
    id: "itad",
    name: "IsThereAnyDeal",
    kind: "comparison",
    products: "compare",
    url: "https://isthereanydeal.com/",
    search: "https://isthereanydeal.com/search/?q=",
    logo: "itad.png",
  },
];

export function filterKeyShops(query: string, kind: KeyShopKind | "all") {
  const term = query.trim().toLocaleLowerCase();
  return KEY_SHOPS.filter(
    (shop) =>
      (kind === "all" || shop.kind === kind) &&
      `${shop.name} ${shop.alias ?? ""} ${new URL(shop.url).hostname}`
        .toLocaleLowerCase()
        .includes(term),
  );
}
export function keyShopUrl(shop: KeyShop, appId: number, name: string) {
  if (shop.id === "gg") return externalKeyComparison(appId);
  const title = name.replace(/[™®©]/g, "").trim();
  return shop.search && title ? shop.search + encodeURIComponent(title) : shop.url;
}
