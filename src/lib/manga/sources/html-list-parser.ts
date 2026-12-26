import { load } from "cheerio";
import { extractHtmlList, readField, type ListRequest } from "./html-list";

export function parseHtmlList({ html, list }: ListRequest) {
  const $ = load(html);
  return extractHtmlList(list, $(list.item).toArray(), (root, spec) =>
    readField(spec, (selector, attr) => {
      const item = selector ? $(root).find(selector).first() : $(root);
      return attr ? item.attr(attr) : item.text();
    }),
  );
}
