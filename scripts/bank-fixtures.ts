// Money is represented in paise. Fixture order is part of the record-key contract.
export function bankFixtures(minimum = 100000n) {
  const opening = 200000n;
  const cutoff = opening - minimum;
  const rows: [string, string, bigint][] = [
    ["S", "W", cutoff - 100n],
    ["S", "W", cutoff],
    ["S", "W", cutoff + 100n],
    ["C", "W", cutoff + 100n],
    ["S", "W", opening + 1n],
    ["S", "N", 0n],
    ["S", "D", 12345n],
    ["S", "I", 0n],
    ["S", "W", cutoff + 1n],
    ["S", "W", cutoff - 1n],
  ];
  function digits(n: bigint) {
    if (n < 0n || n > 999999999n) throw Error("Amount outside PIC 9(7)V99");
    return n.toString().padStart(9, "0");
  }
  const accounts: string[] = [],
    transactions: string[] = [];
  rows.forEach(([kind, operation, amount], i) => {
    const key = String(i + 1).padStart(4, "0");
    accounts.push(key + kind + digits(opening));
    transactions.push(key + operation + digits(amount));
  });
  return { ACCOUNTS: accounts.join("\n") + "\n", TRANSACTIONS: transactions.join("\n") + "\n" };
}

// Only the checkout's CRLF delimiter can differ. Keep record bytes, order and final LF exact.
export function fixtureText(text: string) {
  return text.replaceAll("\r\n", "\n");
}
