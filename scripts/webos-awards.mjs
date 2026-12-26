import { awardKey, categoryTotals } from "../src/lib/awards-history.ts";

// Keep the table in its original order for the winners feed. The indexes
// reference its rows instead of embedding the same credits a second time.
export function packAwards(table) {
  const compact = Object.create(null);
  const categories = [];
  const titles = Object.create(null);
  const people = Object.create(null);
  for (const [type, group] of Object.entries(table)) {
    const bucket = (compact[type] = Object.create(null));
    for (const [id, category] of Object.entries(group)) {
      const column = categories.push([type, id]) - 1;
      // Parse only the rows requested by a badge or history page. Keeping
      // the tuples as individual strings also limits UTF-16 widening.
      const rows = category.entries.map((entry, index) => {
        if (entry.title) (titles[awardKey(entry.title)] ??= []).push(column, index);
        entry.recipients.forEach((name, person) => {
          const key = awardKey(name);
          if (key) (people[key] ??= []).push(column, index, person);
        });
        return JSON.stringify([
          entry.year,
          entry.title,
          entry.recipients,
          entry.won !== false,
          entry.imdb,
        ]);
      });
      bucket[id] = { name: category.name, rows, totals: categoryTotals(category.entries) };
    }
  }
  for (const index of [titles, people]) {
    for (const key of Object.keys(index)) index[key] = index[key].join(",");
  }
  return { table: compact, categories, titles, people };
}
