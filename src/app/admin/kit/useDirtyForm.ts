"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/*
 * Save only when something changed (docs/plans/requests-and-save-state.md, slice 1). A form that edits an existing thing keeps its Save off until a field differs from what was loaded or last
 * saved, and turns it off again when the field is put back.
 */

/** A form's fields as they are now: name → its values in order (a checkbox that is off has none). */
type Fields = Map<string, string>;

/** Joins a field's values; the separator cannot be typed into a field. */
const SEP = "\u0000";

/**
 * Reads every named field of the form, the ones outside it tied by form="…" too. Unlike FormData it keeps a disabled
 * field (a form disables its fields while it saves, which is no change) and names every checkbox and radio group even
 * when nothing is ticked, so ticking one off is a change. A file picker counts only while it holds a file; fields
 * marked data-dirty-ignore and buttons do not count.
 */
export function readFields(form: HTMLFormElement): Fields {
  const values = new Map<string, string[]>();
  for (const element of Array.from(form.elements)) {
    if (
      !(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement)
    ) {
      continue;
    }
    const name = element.name;
    if (!name || element.dataset.dirtyIgnore !== undefined) continue;
    if (element instanceof HTMLInputElement) {
      const type = element.type;
      if (type === "submit" || type === "button" || type === "reset" || type === "image") continue;
      if (type === "file" && !element.files?.length) continue;
    }
    const list = values.get(name) ?? [];
    values.set(name, list);
    if (element instanceof HTMLSelectElement) {
      for (const option of Array.from(element.selectedOptions)) list.push(option.value);
    } else if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
      if (element.checked) list.push(element.value);
    } else if (element instanceof HTMLInputElement && element.type === "file") {
      for (const file of Array.from(element.files ?? [])) list.push(`${file.name}:${file.size}:${file.lastModified}`);
    } else {
      list.push(element.value);
    }
  }
  return new Map(Array.from(values, ([name, list]) => [name, list.join(SEP)]));
}

function sameFields(a: Fields, b: Fields): boolean {
  if (a.size !== b.size) return false;
  for (const [name, value] of a) if (b.get(name) !== value) return false;
  return true;
}

/**
 * Whether a form holds unsaved changes. The fields are read (readFields) once the form has mounted and again after
 * each successful save (`saved`); `dirty` is true while what is in the form now differs from that. It is checked on
 * every input and change event of the form's fields, whenever the form's fields or their values change in the page
 * (rows added or removed, a hidden field a picker writes) and after every render of the component that calls it, so
 * a field put back as it was turns it off again.
 *
 * - `saved`: a value that changes on every successful save, such as the action's state while it reports success
 *   (`state.ok ? state : null`). The fields are read anew then. Null or undefined never resets.
 * - `rebase`: a value that changes when the server re-renders the form with other fields (a row added or removed by
 *   an action outside the form). The fields are then taken as the page shows them, except those the person edited
 *   since the last save, which keep what they were loaded with, so an unsaved edit stays an edit.
 *
 * `markDirty()` is for a control whose value never reaches a named field: it keeps `dirty` on until the next save.
 * Before the page's scripts run `dirty` is false, so the server's HTML draws Save off.
 */
export function useDirtyForm(
  formRef: RefObject<HTMLFormElement | null>,
  { saved, rebase }: { saved?: unknown; rebase?: unknown } = {},
): { dirty: boolean; markDirty: () => void; recheck: () => void } {
  const base = useRef<Fields | null>(null);
  const forced = useRef(false);
  // The names of the fields the person typed in or changed since the fields were last read.
  const touched = useRef(new Set<string>());
  const [dirty, setDirty] = useState(false);

  const recheck = useCallback(() => {
    const form = formRef.current;
    if (!form || !base.current) return;
    setDirty(forced.current || !sameFields(readFields(form), base.current));
  }, [formRef]);

  // After mount, and after each successful save: what the form holds now is what is saved.
  const lastSaved = useRef<unknown>(undefined);
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    if (base.current && (saved === null || saved === undefined || saved === lastSaved.current)) return;
    lastSaved.current = saved;
    base.current = readFields(form);
    forced.current = false;
    touched.current.clear();
    setDirty(false);
  }, [formRef, saved]);

  // The server changed which fields the form has: what the person did not edit is taken as the page shows it now.
  const lastRebase = useRef(rebase);
  useEffect(() => {
    const form = formRef.current;
    if (!form || !base.current || Object.is(rebase, lastRebase.current)) return;
    lastRebase.current = rebase;
    const now = readFields(form);
    const next: Fields = new Map();
    for (const [name, value] of now) {
      next.set(name, touched.current.has(name) && base.current.has(name) ? base.current.get(name)! : value);
    }
    base.current = next;
    recheck();
  }, [formRef, rebase, recheck]);

  // After every render of the caller: controlled fields it holds in state are in the page by now.
  useEffect(() => {
    recheck();
  });

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    // Read after the event has run its course, never in the middle of it: a render between the browser's change and
    // React's own onChange would put a controlled field back to its old value and lose what was typed.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      if (timer === undefined) {
        timer = setTimeout(() => {
          timer = undefined;
          recheck();
        }, 0);
      }
    };
    // On the document, so a field outside the form (form="…", the top bar's controls) is heard too.
    const onEvent = (event: Event) => {
      const target = event.target;
      if (
        (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) &&
        target.form === form
      ) {
        if (target.name) touched.current.add(target.name);
        later();
      }
    };
    // A reset puts the fields back after the event.
    document.addEventListener("input", onEvent, true);
    document.addEventListener("change", onEvent, true);
    form.addEventListener("reset", later);
    const observer = new MutationObserver(later);
    observer.observe(form, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["value", "checked", "selected", "name"],
    });
    return () => {
      document.removeEventListener("input", onEvent, true);
      document.removeEventListener("change", onEvent, true);
      form.removeEventListener("reset", later);
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [formRef, recheck]);

  const markDirty = useCallback(() => {
    forced.current = true;
    setDirty(true);
  }, []);

  return { dirty, markDirty, recheck };
}
