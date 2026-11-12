import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoriaCrise } from "./Setor";

afterEach(cleanup);

describe("memória de crise", () => {
  it("avisa a data e a idade quando o card vem do disco; sem velho_de não mostra nada", () => {
    const quando = new Date(Date.now() - 5 * 3_600_000).toISOString();
    render(<MemoriaCrise velho={quando} />);
    expect(screen.getByRole("status").textContent).toMatch(/^Fontes fora do ar: mostrando os últimos dados guardados, de .* \(há 5 h\)\.$/);
    cleanup();
    const { container } = render(<MemoriaCrise velho={null} />);
    expect(container.textContent).toBe("");
  });
});
