import { webcrypto } from "node:crypto";
import "fake-indexeddb/auto";

Object.defineProperty(globalThis, "crypto", {
  configurable: true,
  value: webcrypto,
});

if (!Blob.prototype.text) {
  Blob.prototype.text = function text() {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(this);
    });
  };
}
