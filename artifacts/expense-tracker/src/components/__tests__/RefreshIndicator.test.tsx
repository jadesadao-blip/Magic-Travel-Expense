/**
 * Unit tests for <RefreshIndicator>.
 *
 * RefreshIndicator receives two props:
 *   - isFetching: boolean
 *   - secondsAgo: number
 *
 * Render contract:
 *   - isFetching === true              → animated spinner SVG (animate-spin)
 *   - isFetching === false, secondsAgo >= 5  → span text "{N}s ago"
 *   - isFetching === false, 0 < secondsAgo < 5 → span text "ໄໝ່ສຸດ"
 *   - isFetching === false, secondsAgo === 0 → renders nothing (null)
 *
 * No mocks needed — the component has no external dependencies.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

import { RefreshIndicator } from "@/components/RefreshIndicator";

describe("RefreshIndicator", () => {
  describe("when isFetching is true", () => {
    it("renders an animated spinner SVG", () => {
      const { container } = render(
        <RefreshIndicator isFetching={true} secondsAgo={0} />,
      );
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg).toHaveClass("animate-spin");
    });

    it("does not render any text label while spinning", () => {
      render(<RefreshIndicator isFetching={true} secondsAgo={0} />);
      expect(screen.queryByText(/ago/)).not.toBeInTheDocument();
      expect(screen.queryByText("ໄໝ່ສຸດ")).not.toBeInTheDocument();
    });

    it("shows spinner even when secondsAgo is non-zero (fetching takes priority)", () => {
      const { container } = render(
        <RefreshIndicator isFetching={true} secondsAgo={30} />,
      );
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg).toHaveClass("animate-spin");
    });
  });

  describe("when isFetching is false and secondsAgo >= 5", () => {
    it("renders 'Ns ago' label for secondsAgo=5", () => {
      const { container } = render(
        <RefreshIndicator isFetching={false} secondsAgo={5} />,
      );
      expect(screen.getByText("5s ago")).toBeInTheDocument();
      expect(container.querySelector("svg")).toBeNull();
    });

    it("renders 'Ns ago' label for secondsAgo=10", () => {
      render(<RefreshIndicator isFetching={false} secondsAgo={10} />);
      expect(screen.getByText("10s ago")).toBeInTheDocument();
    });

    it("renders 'Ns ago' label for secondsAgo=60", () => {
      render(<RefreshIndicator isFetching={false} secondsAgo={60} />);
      expect(screen.getByText("60s ago")).toBeInTheDocument();
    });

    it("does not render a spinner when idle with elapsed time", () => {
      const { container } = render(
        <RefreshIndicator isFetching={false} secondsAgo={30} />,
      );
      expect(container.querySelector("svg")).toBeNull();
    });
  });

  describe("when isFetching is false and 0 < secondsAgo < 5", () => {
    it("renders 'ໄໝ່ສຸດ' for secondsAgo=1", () => {
      const { container } = render(
        <RefreshIndicator isFetching={false} secondsAgo={1} />,
      );
      expect(screen.getByText("ໄໝ່ສຸດ")).toBeInTheDocument();
      expect(container.querySelector("svg")).toBeNull();
    });

    it("renders 'ໄໝ່ສຸດ' for secondsAgo=4 (boundary: < 5)", () => {
      render(<RefreshIndicator isFetching={false} secondsAgo={4} />);
      expect(screen.getByText("ໄໝ່ສຸດ")).toBeInTheDocument();
    });

    it("does not render 'Ns ago' label when very fresh", () => {
      render(<RefreshIndicator isFetching={false} secondsAgo={3} />);
      expect(screen.queryByText(/ago/)).not.toBeInTheDocument();
    });
  });

  describe("when isFetching is false and secondsAgo === 0", () => {
    it("renders nothing (null) when idle with no elapsed time", () => {
      const { container } = render(
        <RefreshIndicator isFetching={false} secondsAgo={0} />,
      );
      expect(container.firstChild).toBeNull();
    });

    it("renders no spinner and no label", () => {
      render(<RefreshIndicator isFetching={false} secondsAgo={0} />);
      expect(screen.queryByText(/ago/)).not.toBeInTheDocument();
      expect(screen.queryByText("ໄໝ່ສຸດ")).not.toBeInTheDocument();
    });
  });

  describe("boundary: secondsAgo=5 is 'Ns ago', not 'ໄໝ່ສຸດ'", () => {
    it("renders '5s ago' (not 'ໄໝ່ສຸດ') exactly at the threshold", () => {
      render(<RefreshIndicator isFetching={false} secondsAgo={5} />);
      expect(screen.getByText("5s ago")).toBeInTheDocument();
      expect(screen.queryByText("ໄໝ່ສຸດ")).not.toBeInTheDocument();
    });
  });
});
