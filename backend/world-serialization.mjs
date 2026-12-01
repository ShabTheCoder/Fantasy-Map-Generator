const typedArrayNames = [
  "Uint8Array", "Uint8ClampedArray", "Uint16Array", "Uint32Array",
  "Int8Array", "Int16Array", "Int32Array", "Float32Array", "Float64Array",
  "BigInt64Array", "BigUint64Array"
];

export function stringifyWorld(value) {
  return JSON.stringify(value, (_key, current) => {
    if (ArrayBuffer.isView(current)) {
      const bytes = Buffer.from(current.buffer, current.byteOffset, current.byteLength);
      return {
        $fmg: "typed-array",
        type: current.constructor.name,
        length: current.length,
        data: bytes.toString("base64")
      };
    }
    if (current instanceof ArrayBuffer) {
      return { $fmg: "array-buffer", data: Buffer.from(current).toString("base64") };
    }
    if (current instanceof Map) return { $fmg: "map", entries: [...current.entries()] };
    if (current instanceof Set) return { $fmg: "set", values: [...current.values()] };
    if (typeof current === "bigint") return { $fmg: "bigint", value: current.toString() };
    return current;
  });
}

export function parseWorld(serialized) {
  return JSON.parse(serialized, (_key, value) => {
    if (!value || typeof value !== "object" || typeof value.$fmg !== "string") return value;

    if (value.$fmg === "typed-array" && typedArrayNames.includes(value.type)) {
      const Constructor = globalThis[value.type];
      const bytes = Buffer.from(value.data, "base64");
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      return new Constructor(buffer, 0, value.length);
    }
    if (value.$fmg === "array-buffer") {
      const bytes = Buffer.from(value.data, "base64");
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
    if (value.$fmg === "map") return new Map(value.entries);
    if (value.$fmg === "set") return new Set(value.values);
    if (value.$fmg === "bigint") return BigInt(value.value);
    return value;
  });
}
