/**
 * Runs jobs one after the other, in the order in which they come. For something that takes a whole
 * new record in place of the old one: two that start from the same record would lose one of them.
 */
export function takingTurns(): <T>(job: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (job) => {
    const turn = last.then(job);
    last = turn.catch(() => {});
    return turn;
  };
}
