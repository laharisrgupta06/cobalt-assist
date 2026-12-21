// Permit exactly one fixed-format decimal initializer change in the disposable
// candidate. Do not compare its value to the answer. The numerical oracle does that.
export function rateOnly(before: string, after: string) {
  const a = before.split(/\r?\n/),
    b = after.split(/\r?\n/);
  if (a.length !== b.length) return "line-count";
  const changes = a.flatMap((line, i) => (line === b[i] ? [] : [i]));
  if (changes.length !== 1) return "changed-lines";
  const i = changes[0]!,
    line = b[i]!;
  if (!/^ {7,}05 +FILLER +PIC +V9\(4\) +VALUE +0?\.\d{1,4}\. *$/i.test(line) || line.length > 72)
    return "outside-literal";
  const original = a[i]!;
  if (
    !/^ {7,}05 +FILLER +PIC +V9\(4\) +VALUE +\.36\. *$/i.test(original) ||
    i === 0 ||
    !a[i - 1]!.includes("VALUE 3000000.")
  )
    return "wrong-location";
  return "allowed";
}
