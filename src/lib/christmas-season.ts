/** Local calendar dates: the whole of December, every year. */
export function isChristmasSeason(date = new Date()): boolean {
  return date.getMonth() === 11;
}
