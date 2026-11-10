import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { abaDoHash, useHashAba } from "./useHashAba";

afterEach(() => {
  window.location.hash = "";
});

describe("abaDoHash", () => {
  it("aceita so #sec-NN e cai na visao geral no resto", () => {
    expect(abaDoHash("#sec-06")).toBe("sec-06");
    expect(abaDoHash("")).toBe("sec-00");
    expect(abaDoHash("#qualquer")).toBe("sec-00");
    expect(abaDoHash("#sec-99", ["sec-00", "sec-01"])).toBe("sec-00");
  });
});

describe("useHashAba", () => {
  it("acompanha o hashchange", () => {
    const { result } = renderHook(() => useHashAba());
    expect(result.current).toBe("sec-00");
    act(() => {
      window.location.hash = "#sec-03";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(result.current).toBe("sec-03");
  });
});
