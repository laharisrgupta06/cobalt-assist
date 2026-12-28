import { expect, test } from "./app.js";

/** The page used to write slightly older text back into the editor, which dropped letters typed meanwhile. */
for (const rate of [1, 3, 6])
  test(`keeps every letter typed, on a computer ${rate} times slower`, async ({ app }) => {
    test.slow(); // the page is slowed down on purpose
    await app.open("banking");
    await app.openFile("src/WITHDRAW.cbl");
    const cdp = await app.page.context().newCDPSession(app.page);
    await app.type(17, "");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    const lines = Array.from({ length: 12 }, (_, i) => `N${i}-THE-QUICK-BROWN-FOX-JUMPS-OVER-DOGS`);
    for (const [i, line] of lines.entries()) {
      await app.page.keyboard.press("Control+End");
      await app.page.keyboard.type("\n" + line, { delay: [0, 3, 8, 15][i % 4] });
    }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const kept = () => app.page.evaluate("JSON.stringify(localStorage)") as Promise<string>;
    await expect
      .poll(async () => {
        const text = await kept();
        return lines.filter((l) => !text.includes(l));
      })
      .toEqual([]);
  });
