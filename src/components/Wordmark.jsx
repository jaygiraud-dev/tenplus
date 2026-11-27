const RATIO = 700 / 170;

export default function Wordmark({ size = 22, inline = true }) {
  const Tag = inline ? "span" : "div";
  const h = size * 1.15;
  return (
    <Tag
      className="tenplus-wordmark"
      role="img"
      aria-label="TenPlus"
      style={{ display: inline ? "inline-block" : "block", height: h, width: h * RATIO }}
    />
  );
}
