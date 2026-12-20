/**
 * Line diff for the inline proposal preview: which original lines are removed and which new lines are
 * inserted after them. Common prefix and suffix are trimmed, then the middle uses an LCS table, which is
 * fine for source files of a few thousand lines.
 */

/** Lines `[aStart, aEnd)` of `a` are replaced by lines `[bStart, bEnd)` of `b` (0-based). */
export interface Hunk {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

export const splitLines = (text: string): string[] => text.replace(/\r\n?/g, "\n").split("\n");

export function diffLines(a: readonly string[], b: readonly string[]): Hunk[] {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (
    suf < a.length - pre &&
    suf < b.length - pre &&
    a[a.length - 1 - suf] === b[b.length - 1 - suf]
  )
    suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  if (!A.length && !B.length) return [];

  // lcs[i][j] = length of the LCS of A[i..] and B[j..]
  const lcs: Uint32Array[] = Array.from(
    { length: A.length + 1 },
    () => new Uint32Array(B.length + 1),
  );
  for (let i = A.length - 1; i >= 0; i--)
    for (let j = B.length - 1; j >= 0; j--)
      lcs[i]![j] =
        A[i] === B[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);

  const hunks: Hunk[] = [];
  let open: Hunk | null = null;
  const touch = (i: number, j: number) => {
    open ??= { aStart: pre + i, aEnd: pre + i, bStart: pre + j, bEnd: pre + j };
  };
  const close = () => {
    if (open) hunks.push(open);
    open = null;
  };
  let i = 0;
  let j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) {
      close();
      i++;
      j++;
    } else if (j < B.length && (i === A.length || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) {
      touch(i, j);
      j++;
      open!.bEnd = pre + j;
    } else {
      touch(i, j);
      i++;
      open!.aEnd = pre + i;
    }
  }
  close();
  return hunks;
}
