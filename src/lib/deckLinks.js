
export const mintToken = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const deckUrl = (token) => `${typeof window !== "undefined" ? window.location.origin : ""}/deck/${token}`;
