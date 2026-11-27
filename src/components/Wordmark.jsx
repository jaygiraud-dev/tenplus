const RATIO = 830 / 292;

export default function Wordmark({ size = 22, inline = true }) {
  const Tag = inline ? "span" : "div";
  const h = size * 1.15;
  return (
    <Tag
      className="acme-wordmark"
      role="img"
      aria-label="ACME"
      style={{ display: inline ? "inline-block" : "block", height: h, width: h * RATIO }}
    />
  );
}
