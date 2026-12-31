import { act, renderHook } from "@testing-library/react";
import { type ObjectConfig } from "src/config";
import { f } from "src/configBuilders";
import { createObjectState } from "src/fields/objectField";
import { type AuthorInput, type BookInput } from "src/formStateDomain";
import { useFormState } from "src/useFormState";

describe("value field transforms", () => {
  it("uses the transformed value for validation, dirty checks and saving", () => {
    const maybeAutoSave = vi.fn();
    const form = createObjectState<BookInput>(
      {
        title: {
          type: "value",
          transform: (title) => title.toUpperCase(),
          rules: [({ value }) => (value === "DRAFT" ? "Draft title" : undefined)],
        },
      },
      { title: "BOOK" },
      { maybeAutoSave },
    );

    form.title.value = "book";
    expect(form.dirty).toBe(false);
    expect(maybeAutoSave).not.toHaveBeenCalled();

    form.title.focus();
    form.title.set("draft");
    expect(form.title.errors).toEqual(["Draft title"]);
    expect(form.value.title).toBe("DRAFT");
    expect(maybeAutoSave).not.toHaveBeenCalled();
    form.title.value = "final";
    form.title.blur();
    expect(form.valid).toBe(true);
    expect(form.changedValue).toEqual({ title: "FINAL" });
    expect(maybeAutoSave).toHaveBeenCalledTimes(1);
  });

  it("transforms each edit once even when blur trims the result", () => {
    const transform = vi.fn((title: string) => `Book: ${title}`);
    const config = f.config<BookInput>({ title: f.value<string>().transform(transform).req() });
    const form = createObjectState<BookInput>(config, {});
    form.title.focus();
    form.title.value = "Dune ";
    expect(form.title.value).toBe("Book: Dune ");
    form.title.blur();
    expect(form.title.value).toBe("Book: Dune");
    expect(form.title.required).toBe(true);
    expect(transform).toHaveBeenCalledTimes(1);
  });

  it("does not schedule a second save when a programmatic edit needs trimming", () => {
    const maybeAutoSave = vi.fn();
    const form = createObjectState<BookInput>(
      { title: { type: "value", transform: (title) => `Book: ${title}` } },
      {},
      { maybeAutoSave },
    );
    form.title.set("Dune ");
    expect(form.title.value).toBe("Book: Dune");
    expect(maybeAutoSave).toHaveBeenCalledTimes(1);
  });

  it("keeps initial values, server acknowledgements and resets as supplied", () => {
    type Input = Pick<AuthorInput, "firstName">;
    const transform = vi.fn((value: string) => value.toUpperCase());
    const config: ObjectConfig<Input> = { firstName: { type: "value", transform } };
    const { result } = renderHook(() => useFormState({ config, init: { input: { firstName: "Bob" } as Input } }));
    const form = result.current;
    expect(form.firstName.value).toBe("Bob");
    act(() => form.firstName.set("fred"));
    expect(form.changedValue).toEqual({ firstName: "FRED" });
    // A second edit arrives before the server acknowledges the first one.
    act(() => form.firstName.set("sam"));
    act(() => form.update({ firstName: "Fred" }));
    expect(form.firstName.originalValue).toBe("Fred");
    expect(form.firstName.value).toBe("SAM");
    act(() => form.revertChanges());
    expect(form.firstName.value).toBe("Fred");
    expect(form.dirty).toBe(false);
    expect(transform.mock.calls).toEqual([["fred"], ["sam"]]);
  });

  it("skips cleared inputs and treats a transformed empty string as a deletion", () => {
    const transform = vi.fn((value: string) => value.replaceAll("-", ""));
    const config: ObjectConfig<BookInput> = { title: { type: "value", transform } };
    const form = createObjectState<BookInput>(config, { title: "Old" });
    form.title.set("---");
    expect(form.changedValue).toEqual({ title: null });
    const empty = createObjectState<BookInput>(config, {});
    for (const value of [null, undefined, "", "---"]) {
      empty.title.value = value;
      expect(empty.title.value).toBeUndefined();
    }
    expect(transform.mock.calls).toEqual([["---"], ["---"]]);
  });

  it("applies nested transforms to bulk writes with auto-save disabled", () => {
    const maybeAutoSave = vi.fn();
    const form = createObjectState<AuthorInput>(
      {
        address: {
          type: "object",
          config: { city: { type: "value", transform: (city: string) => city.toUpperCase() } },
        },
        books: { type: "list", config: { title: { type: "value", transform: (title) => title.trimStart() } } },
      },
      { address: { city: "Boston" }, books: [{ title: "Original" }] },
      { maybeAutoSave },
    );
    form.set({ address: { city: "Paris" } }, { autoSave: false });
    form.books.rows[0].set({ title: "  New" }, { autoSave: false });
    expect(form.address.city.value).toBe("PARIS");
    expect(form.books.rows[0].title.value).toBe("New");
    expect(maybeAutoSave).not.toHaveBeenCalled();
  });

  it("transforms zero after adapting it to the stored type", () => {
    const form = createObjectState<{ count: number }>(
      { count: { type: "value", transform: (count) => Math.max(1, count) } },
      { count: 3 },
    );
    const text = form.count.adapt({ toValue: String, fromValue: Number });
    text.set("0");
    expect(form.count.value).toBe(1);
    expect(text.value).toBe("1");
  });

  it("checks read-only state before invoking the transform and leaves rejected edits untouched", () => {
    const transform = vi.fn(() => {
      throw new Error("Rejected");
    });
    const form = createObjectState<BookInput>(
      { title: { type: "value", readOnly: true, transform } },
      { title: "Old" },
    );
    expect(() => form.title.set("new")).toThrow("readOnly");
    expect(transform).not.toHaveBeenCalled();
    form.title.readOnly = false;
    expect(() => form.title.set("new")).toThrow("Rejected");
    expect(form.title.value).toBe("Old");
    expect(form.dirty).toBe(false);
  });
});
