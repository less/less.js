/** The one use of Node's `Buffer` in the bundle: an inline source map as base64. */
export const Buffer = {
  from: (text) => ({ toString: () => btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join("")) })
};
