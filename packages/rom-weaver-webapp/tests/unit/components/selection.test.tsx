// @vitest-environment happy-dom
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SelectionCheckList, type SelectionItem } from "../../../src/public/react/components/ds/selection.tsx";

const items: SelectionItem[] = [
  { id: "patch-a", name: "patch-a.ips", selectable: true },
  { id: "patch-b", name: "patch-b.ips", selectable: true },
];

/** A fresh array carrying the same candidates - what the host form hands down on every progress tick. */
const sameItems = (): SelectionItem[] => items.map((item) => ({ ...item }));

const countChecked = (checkboxes: HTMLElement[]) =>
  checkboxes.filter((checkbox) => (checkbox as HTMLInputElement).checked).length;

const submitLabel = (count: number) => `Add ${count} patches`;

describe("SelectionCheckList", () => {
  it("starts with no patches selected and can select or clear all", () => {
    const onSubmit = vi.fn();
    const { getAllByRole, getByRole } = render(
      <SelectionCheckList items={items} onSubmit={onSubmit} submitLabel={submitLabel} />,
    );

    expect(getAllByRole("checkbox").every((checkbox) => !(checkbox as HTMLInputElement).checked)).toBe(true);
    expect((getByRole("button", { name: "Add 0 patches" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(getByRole("button", { name: "Select all" }));
    expect(getAllByRole("checkbox").every((checkbox) => (checkbox as HTMLInputElement).checked)).toBe(true);
    fireEvent.click(getByRole("button", { name: "Clear all" }));
    expect(getAllByRole("checkbox").every((checkbox) => !(checkbox as HTMLInputElement).checked)).toBe(true);

    fireEvent.click(getByRole("button", { name: "Select all" }));
    fireEvent.click(getByRole("button", { name: "Add 2 patches" }));
    expect(onSubmit).toHaveBeenCalledWith(["patch-a", "patch-b"]);
  });

  it("keeps unchecked patches unchecked while the host re-renders with an equivalent list", () => {
    const onSubmit = vi.fn();
    const { getAllByRole, getByRole, rerender } = render(
      <SelectionCheckList items={sameItems()} onSubmit={onSubmit} submitLabel={submitLabel} />,
    );

    fireEvent.click(getAllByRole("checkbox")[0] as HTMLElement);
    expect(countChecked(getAllByRole("checkbox"))).toBe(1);

    // Background work keeps ticking: same candidates, brand-new array identity every time.
    for (let tick = 0; tick < 3; tick += 1) {
      rerender(<SelectionCheckList items={sameItems()} onSubmit={onSubmit} submitLabel={submitLabel} />);
    }

    expect((getAllByRole("checkbox")[0] as HTMLInputElement).checked).toBe(true);
    expect(countChecked(getAllByRole("checkbox"))).toBe(1);
    fireEvent.click(getByRole("button", { name: "Add 1 patches" }));
    expect(onSubmit).toHaveBeenCalledWith(["patch-a"]);
  });

  it("re-seeds the selection when the candidate set itself changes", () => {
    const { getAllByRole, rerender } = render(
      <SelectionCheckList items={sameItems()} onSubmit={vi.fn()} submitLabel={submitLabel} />,
    );

    fireEvent.click(getAllByRole("checkbox")[0] as HTMLElement);
    expect(countChecked(getAllByRole("checkbox"))).toBe(1);

    rerender(
      <SelectionCheckList
        items={[...sameItems(), { id: "patch-c", name: "patch-c.ips", selectable: true }]}
        onSubmit={vi.fn()}
        submitLabel={submitLabel}
      />,
    );

    expect(countChecked(getAllByRole("checkbox"))).toBe(0);
  });

  it("does not search the list of selected files once per row", () => {
    const many = Array.from({ length: 50 }, (_, index) => ({
      defaultSelected: true,
      id: `file-${index}`,
      name: `file-${index}`,
      selectable: true,
    }));
    let searches = 0;
    const spies = (["includes", "indexOf"] as const).map((method) => {
      const original = Array.prototype[method] as (...args: unknown[]) => unknown;
      return vi.spyOn(Array.prototype, method).mockImplementation(function (this: unknown[], ...args: unknown[]) {
        if (this[0] === "file-0") searches += 1;
        return original.apply(this, args) as never;
      });
    });
    try {
      const { getAllByRole, getByRole } = render(
        <SelectionCheckList items={many} onSubmit={vi.fn()} submitLabel={submitLabel} />,
      );
      expect(countChecked(getAllByRole("checkbox"))).toBe(50);
      fireEvent.click(getAllByRole("checkbox")[7] as HTMLElement);
      expect(countChecked(getAllByRole("checkbox"))).toBe(49);
      expect(getByRole("button", { name: "Select all" })).toBeTruthy();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(searches).toBe(0);
  });

  it("keeps an explicit default selection", () => {
    const onSubmit = vi.fn();
    const { getAllByRole, getByRole } = render(
      <SelectionCheckList
        items={[items[0] as SelectionItem, { ...(items[1] as SelectionItem), defaultSelected: true }]}
        onSubmit={onSubmit}
        submitLabel={submitLabel}
      />,
    );

    expect((getAllByRole("checkbox")[0] as HTMLInputElement).checked).toBe(false);
    expect((getAllByRole("checkbox")[1] as HTMLInputElement).checked).toBe(true);
    fireEvent.click(getByRole("button", { name: "Add 1 patches" }));
    expect(onSubmit).toHaveBeenCalledWith(["patch-b"]);
  });
});
