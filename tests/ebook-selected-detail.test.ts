import assert from "node:assert/strict";
import test from "node:test";
import type { EBook } from "../src/lib/ebook/api";
import { selectedBookDetail } from "../src/lib/ebook/selected-detail";

const hit: EBook = {
  id: "openlibrary:1",
  source: "openlibrary",
  authors: ["Writer"],
  title: "Book",
  cover: "cover.jpg",
  description: "Excerpt",
  genres: ["Novel"],
  year: 1990,
  publishedAt: "1990",
  pages: 231,
};

test("opening an Open Library work keeps search fields omitted by the work endpoint", () => {
  const work: EBook = {
    id: hit.id,
    source: hit.source,
    title: "New title",
    authors: [],
    genres: [],
    description: "Full synopsis",
    publishedAt: undefined,
    cover: undefined,
    year: undefined,
  };
  assert.deepEqual(selectedBookDetail(hit, work), {
    ...hit,
    title: work.title,
    description: work.description,
  });
  assert.equal(selectedBookDetail(undefined, work), work);
});

test("late book details never replace a different selection or lose siblings", () => {
  const other = { ...hit, id: "openlibrary:2" };
  const series = { ...hit, books: [hit, other] };
  const work = { ...hit, title: "Revised" };
  const selection = selectedBookDetail(series, work);
  assert.equal(selection.title, work.title);
  assert.deepEqual(selection.books, [work, other]);
  const sequel = { ...other, title: "New second volume" };
  const updated = selectedBookDetail(series, sequel);
  assert.equal(updated.id, series.id);
  assert.deepEqual(updated.books, [hit, sequel]);
  assert.equal(selectedBookDetail(other, work), other);
});
