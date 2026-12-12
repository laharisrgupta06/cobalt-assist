/** A stack of punched cards drawn in the same projection as the connector grid. */
export function WorkspaceArt() {
  return (
    <svg viewBox="0 0 280 238" aria-hidden className="workspace-art">
      <defs>
        <linearGradient id="card-face" x2="1" y2="1">
          <stop stopColor="#699dff" />
          <stop offset="1" stopColor="#1544c7" />
        </linearGradient>
        <pattern id="paper-grid" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.1" fill="var(--c-accent)" opacity=".24" />
        </pattern>
        <path id="card-shape" d="M0 0 H148 L164 16 V108 H0 Z" />
      </defs>
      <rect width="280" height="238" fill="url(#paper-grid)" />
      <g fill="none" stroke="var(--c-accent)" strokeWidth="1.4" strokeDasharray="4 4" opacity=".6">
        <path d="M12 167 74 201 132 170M170 48 212 25 267 55M28 56 68 79" />
      </g>
      {[
        [12, 167],
        [267, 55],
        [28, 56],
      ].map(([x, y]) => (
        <circle
          key={x}
          cx={x}
          cy={y}
          r="4"
          fill="var(--c-surface)"
          stroke="var(--c-accent)"
          strokeWidth="2"
        />
      ))}
      {["#15347a", "#1b77ae", "url(#card-face)"].map((fill, i) => (
        <g
          key={fill}
          transform={"translate(116 " + (85 - i * 32) + ") matrix(.86 .46 -.86 .46 0 0)"}
        >
          <use href="#card-shape" transform="translate(5 5)" fill="#163e9d" />
          <use href="#card-shape" fill={fill} stroke="#c4dcff" strokeWidth="1.5" />
          {Array.from({ length: 18 }, (_, n) => (
            <rect
              key={n}
              x={10 + n * 8}
              y="91"
              width="4"
              height="9"
              fill="#d3efff"
              opacity={n % 4 === 0 ? 1 : 0.52}
            />
          ))}
          {i === 2 && (
            <g fill="#fff">
              <path d="M13 15H70V20H13ZM13 26H47V30H13Z" />
              <path fill="#a1f5eb" d="M113 16H145V32H113Z" />
              {[
                "110010101101010100",
                "001100011011100011",
                "100111001000110101",
                "011001010011001010",
              ].map((line, j) =>
                Array.from(line, (c, k) =>
                  c === "1" ? (
                    <rect
                      key={j + "-" + k}
                      x={10 + k * 8}
                      y={44 + j * 11}
                      width="4"
                      height="7"
                      opacity=".85"
                    />
                  ) : null,
                ),
              )}
            </g>
          )}
        </g>
      ))}
    </svg>
  );
}
