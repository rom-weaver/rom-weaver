import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  type CompressionCodecOption,
  validateCompressionCodecValue,
} from "../../../../lib/compression/codec-fields.ts";
import { DropdownArrow } from "./dropdown-select.tsx";

type CodecComboboxProps = {
  ariaLabel?: string;
  disabled?: boolean;
  forceInvalid?: boolean;
  id?: string;
  inputClassName?: string;
  label?: string;
  multiple?: boolean;
  onChange: (value: string) => void;
  options: readonly CompressionCodecOption[];
  placeholder?: string;
  suggestions?: readonly CompressionCodecOption[];
  value: string;
};

type ActiveToken = {
  end: number;
  query: string;
  start: number;
  token: string;
};
type DropdownPlacement = "above" | "below";
type DropdownFrame = {
  left: number;
  maxHeight: number;
  top: number;
  width: number;
};

const DROPDOWN_GAP = 4;
const DROPDOWN_MARGIN = 8;
const DROPDOWN_MAX_HEIGHT = 178;
const DROPDOWN_MIN_HEIGHT = 84;
const KEYBOARD_TOP_MARGIN_RATIO = 0.16;
const KEYBOARD_BOTTOM_MARGIN_RATIO = 0.56;
const ACTION_BLOCKER_SELECTOR = ".rw-app .run, .rw-modal .btn.primary, .rw-modal .btn.danger";
const OPTION_ROW_HEIGHT = 28;
const OPTION_LIST_CHROME_HEIGHT = 10;

const getActiveToken = (value: string, cursor: number | null | undefined, multiple: boolean): ActiveToken => {
  const position = Math.max(0, Math.min(value.length, cursor ?? value.length));
  const start = multiple ? value.slice(0, position).lastIndexOf(",") + 1 : 0;
  const remaining = value.slice(position);
  const nextComma = multiple ? remaining.indexOf(",") : -1;
  const end = nextComma === -1 ? value.length : position + nextComma;
  const token = value.slice(start, end).trim().toLowerCase();
  return {
    end,
    query: token.split(":")[0] || "",
    start,
    token,
  };
};

const getLevelSuffix = (token: string): string => token.match(/:(\d*)$/)?.[0] || "";
const normalizeSuggestionValue = (value: string): string =>
  value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .join(",");

const getSelectedSuggestionIndex = (
  value: string,
  cursor: number | null | undefined,
  multiple: boolean,
  suggestionOptions: readonly CompressionCodecOption[],
): number => {
  const normalizedValue = normalizeSuggestionValue(value);
  const activeCodec = getActiveToken(value, cursor, multiple).query;
  return suggestionOptions.findIndex((option) => {
    const optionValue = normalizeSuggestionValue(option.value);
    if (!optionValue) return false;
    if (option.replaceValue && normalizedValue === optionValue) return true;
    if (!multiple && normalizedValue === optionValue) return true;
    return activeCodec === optionValue;
  });
};

const getActiveSuggestionIndex = (
  value: string,
  cursor: number | null | undefined,
  multiple: boolean,
  suggestionOptions: readonly CompressionCodecOption[],
): number => {
  const selectedIndex = getSelectedSuggestionIndex(value, cursor, multiple, suggestionOptions);
  return selectedIndex === -1 ? 0 : selectedIndex;
};

const applyCodecSelection = (
  value: string,
  cursor: number | null | undefined,
  multiple: boolean,
  codec: string,
): { cursor: number; value: string } => {
  const active = getActiveToken(value, cursor, multiple);
  const selectedValue = `${codec}${getLevelSuffix(active.token)}`;
  const prefix = value.slice(0, active.start).replace(/\s+$/, "");
  const suffix = value.slice(active.end).replace(/^\s+/, "");
  const nextValue = `${prefix}${selectedValue}${suffix}`;
  return {
    cursor: prefix.length + selectedValue.length,
    value: nextValue,
  };
};

/** The part of the page on screen, which a phone keyboard or pinch zoom makes smaller than the window. */
const getVisibleViewport = () => {
  const viewport = globalThis.visualViewport;
  return {
    height: viewport?.height ?? globalThis.innerHeight,
    left: viewport?.offsetLeft ?? 0,
    top: viewport?.offsetTop ?? 0,
    width: viewport?.width ?? globalThis.innerWidth,
  };
};

/** The lowest the list may reach under the field: the viewport's end, or the first action button below the field. */
const getBelowBoundary = (rect: DOMRect, viewportHeight: number): number => {
  let belowBoundary = viewportHeight - DROPDOWN_MARGIN;
  if (typeof document === "undefined") return belowBoundary;
  for (const blocker of document.querySelectorAll(ACTION_BLOCKER_SELECTOR)) {
    const blockerRect = blocker.getBoundingClientRect();
    const overlapsHorizontally = blockerRect.right > rect.left && blockerRect.left < rect.right;
    if (overlapsHorizontally && blockerRect.top >= rect.bottom && blockerRect.top < belowBoundary) {
      belowBoundary = blockerRect.top - DROPDOWN_MARGIN;
    }
  }
  return belowBoundary;
};

/** Where the option list goes for a field at `rect`, and how tall it may be. */
const layOutDropdown = (
  rect: DOMRect,
  optionCount: number,
  measuredHeight: number | undefined,
): { frame: DropdownFrame; placement: DropdownPlacement } => {
  const viewport = getVisibleViewport();
  const belowBoundary = getBelowBoundary(rect, viewport.height);
  const spaceBelow = belowBoundary - rect.bottom;
  const spaceAbove = rect.top - DROPDOWN_MARGIN;
  const placement: DropdownPlacement = spaceBelow < DROPDOWN_MIN_HEIGHT && spaceAbove > spaceBelow ? "above" : "below";
  const availableSpace = Math.max(
    DROPDOWN_MIN_HEIGHT,
    placement === "above" ? spaceAbove - DROPDOWN_GAP : spaceBelow - DROPDOWN_GAP,
  );
  const maxHeight = Math.min(DROPDOWN_MAX_HEIGHT, availableSpace);
  const estimatedContentHeight = Math.max(
    OPTION_ROW_HEIGHT + OPTION_LIST_CHROME_HEIGHT,
    optionCount * OPTION_ROW_HEIGHT + OPTION_LIST_CHROME_HEIGHT,
  );
  const contentHeight = Math.min(DROPDOWN_MAX_HEIGHT, measuredHeight ?? estimatedContentHeight);
  const placementHeight = Math.min(maxHeight, contentHeight);
  const top =
    placement === "above"
      ? viewport.top + Math.max(DROPDOWN_MARGIN, rect.top - DROPDOWN_GAP - placementHeight)
      : viewport.top + Math.min(rect.bottom + DROPDOWN_GAP, belowBoundary - placementHeight);
  const left =
    viewport.left + Math.max(DROPDOWN_MARGIN, Math.min(rect.left, viewport.width - DROPDOWN_MARGIN - rect.width));
  return {
    frame: {
      left: Math.round(left),
      maxHeight: Math.round(maxHeight),
      top: Math.round(top),
      width: Math.round(rect.width),
    },
    placement,
  };
};

const isInVisibleViewport = (rect: DOMRect | undefined): boolean => {
  const viewport = getVisibleViewport();
  if (!rect) return false;
  const fitsVertically =
    rect.top >= viewport.top + DROPDOWN_MARGIN && rect.bottom <= viewport.top + viewport.height - DROPDOWN_MARGIN;
  const fitsHorizontally =
    rect.left >= viewport.left + DROPDOWN_MARGIN && rect.right <= viewport.left + viewport.width - DROPDOWN_MARGIN;
  return fitsVertically && fitsHorizontally;
};

const getDropdownStyle = (frame: DropdownFrame | null): CSSProperties | undefined =>
  frame
    ? {
        left: frame.left,
        maxHeight: frame.maxHeight,
        position: "fixed",
        top: frame.top,
        width: frame.width,
        zIndex: 10000,
      }
    : undefined;

const getPortalTarget = (input: HTMLInputElement | null): Element | null => {
  if (typeof document === "undefined") return null;
  return input?.closest("dialog, main, [role=dialog], [role=region]") ?? document.body;
};

const getSuggestionValue = (option: CompressionCodecOption): string => option.value;
const getSuggestionSearchText = (option: CompressionCodecOption): string =>
  `${option.label} ${option.value} ${option.searchText || ""}`.toLowerCase();

const CodecCombobox = ({
  ariaLabel,
  disabled,
  forceInvalid,
  id,
  inputClassName = "input",
  label,
  multiple = false,
  onChange,
  options,
  placeholder,
  suggestions,
  value,
}: CodecComboboxProps) => {
  const generatedId = useId();
  const inputId = id || generatedId;
  const listboxId = `${inputId}-options`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const blurTimeoutRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const pointerDownRef = useRef(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [cursor, setCursor] = useState(value.length);
  const [filtering, setFiltering] = useState(false);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<DropdownPlacement>("below");
  const [dropdownFrame, setDropdownFrame] = useState<DropdownFrame | null>(null);
  const activeToken = getActiveToken(value, cursor, multiple);
  const validation = validateCompressionCodecValue(value, options, {
    allowMultiple: multiple,
    label: label || "Codec",
  });
  const invalid = !!forceInvalid || !validation.valid;
  const suggestionOptions = suggestions || options;

  const clearBlurTimeout = useCallback(() => {
    if (blurTimeoutRef.current === null) return;
    globalThis.clearTimeout(blurTimeoutRef.current);
    blurTimeoutRef.current = null;
  }, []);

  useEffect(() => clearBlurTimeout, [clearBlurTimeout]);

  const filteredSuggestions = useMemo(() => {
    if (!filtering) return [...suggestionOptions];
    const query = activeToken.query;
    if (!query) return [...suggestionOptions];
    return suggestionOptions.filter((option) => getSuggestionSearchText(option).includes(query));
  }, [activeToken.query, filtering, suggestionOptions]);
  const selectedSuggestionIndex = useMemo(
    () => getSelectedSuggestionIndex(value, cursor, multiple, filteredSuggestions),
    [cursor, filteredSuggestions, multiple, value],
  );

  useEffect(() => {
    setActiveIndex(selectedSuggestionIndex === -1 ? 0 : selectedSuggestionIndex);
  }, [selectedSuggestionIndex]);

  const updateDropdownFrame = useCallback(
    (measuredHeight?: number) => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const { frame, placement: nextPlacement } = layOutDropdown(rect, filteredSuggestions.length, measuredHeight);
      setPlacement(nextPlacement);
      setDropdownFrame(frame);
    },
    [filteredSuggestions.length],
  );

  const keepInputVisible = useCallback(() => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewport = globalThis.visualViewport;
    const viewportHeight = viewport?.height ?? globalThis.innerHeight;
    // A resize can scroll the field out of a dialog's own scroll area, which scrolling the window
    // cannot undo. The list would then open past the window's edge.
    if (rect.bottom < 0 || rect.top > viewportHeight) {
      inputRef.current?.scrollIntoView({ block: "center", inline: "nearest" });
      return;
    }
    const keyboardLikelyOpen = !!viewport && viewport.height < globalThis.innerHeight - 80;
    const topLimit = keyboardLikelyOpen
      ? Math.max(DROPDOWN_MARGIN, viewportHeight * KEYBOARD_TOP_MARGIN_RATIO)
      : DROPDOWN_MARGIN;
    const bottomLimit = keyboardLikelyOpen
      ? Math.min(viewportHeight - DROPDOWN_MARGIN, viewportHeight * KEYBOARD_BOTTOM_MARGIN_RATIO)
      : viewportHeight - DROPDOWN_MARGIN;
    if (rect.bottom > bottomLimit) {
      globalThis.scrollBy(0, rect.bottom - bottomLimit);
      return;
    }
    if (rect.top < topLimit) {
      globalThis.scrollBy(0, rect.top - topLimit);
    }
  }, []);

  const getRenderedDropdownHeight = useCallback((): number | undefined => {
    const measuredHeight = listRef.current?.getBoundingClientRect().height;
    return measuredHeight && Number.isFinite(measuredHeight) ? measuredHeight : undefined;
  }, []);

  const syncViewportPosition = useCallback(() => {
    keepInputVisible();
    updateDropdownFrame(getRenderedDropdownHeight());
    requestAnimationFrame(() => updateDropdownFrame(getRenderedDropdownHeight()));
  }, [getRenderedDropdownHeight, keepInputVisible, updateDropdownFrame]);

  const focusInputIntoView = () => {
    const input = inputRef.current;
    if (!isInVisibleViewport(input?.getBoundingClientRect())) {
      input?.scrollIntoView({ block: "center", inline: "nearest" });
    }
    for (const delay of [80, 220, 420]) {
      globalThis.setTimeout(syncViewportPosition, delay);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: The local layout helper intentionally runs on open and visible-count changes.
  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(updateDropdownFrame);
    return () => cancelAnimationFrame(frame);
  }, [open, updateDropdownFrame]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The viewport listener intentionally owns the open lifecycle.
  useEffect(() => {
    if (!open) return undefined;
    const viewport = globalThis.visualViewport;
    const handleViewportChange = () => {
      requestAnimationFrame(syncViewportPosition);
    };
    syncViewportPosition();
    viewport?.addEventListener("resize", handleViewportChange);
    viewport?.addEventListener("scroll", handleViewportChange);
    globalThis.addEventListener("scroll", handleViewportChange, { passive: true });
    globalThis.addEventListener("resize", handleViewportChange);
    return () => {
      viewport?.removeEventListener("resize", handleViewportChange);
      viewport?.removeEventListener("scroll", handleViewportChange);
      globalThis.removeEventListener("scroll", handleViewportChange);
      globalThis.removeEventListener("resize", handleViewportChange);
    };
  }, [open, syncViewportPosition]);

  const selectOption = (option: CompressionCodecOption) => {
    const selectedValue = getSuggestionValue(option);
    const next = option.replaceValue
      ? { cursor: selectedValue.length, value: selectedValue }
      : applyCodecSelection(value, cursor, multiple, selectedValue);
    onChange(next.value);
    setCursor(next.cursor);
    setFiltering(false);
    setOpen(false);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!filteredSuggestions.length) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(filteredSuggestions.length - 1, index + 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.max(0, index - 1));
      return;
    }
    if (event.key === "Enter" && open) {
      event.preventDefault();
      selectOption(
        filteredSuggestions[
          Math.max(0, Math.min(activeIndex, filteredSuggestions.length - 1))
        ] as CompressionCodecOption,
      );
    }
  };

  const visible = open && !disabled && filteredSuggestions.length > 0;
  const clampedActiveIndex = Math.max(0, Math.min(activeIndex, filteredSuggestions.length - 1));

  // biome-ignore lint/correctness/useExhaustiveDependencies: The local layout helper intentionally runs after visibility changes.
  useEffect(() => {
    if (!visible) return undefined;
    const frame = requestAnimationFrame(() => {
      const measuredHeight = listRef.current?.getBoundingClientRect().height;
      if (measuredHeight) updateDropdownFrame(measuredHeight);
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, updateDropdownFrame]);

  const dropdown = visible ? (
    <div
      className={placement === "above" ? "codec-combobox-list above" : "codec-combobox-list"}
      id={listboxId}
      ref={listRef}
      role="listbox"
      style={getDropdownStyle(dropdownFrame)}
    >
      {filteredSuggestions.map((option, index) => (
        <div
          aria-selected={index === clampedActiveIndex}
          className={index === clampedActiveIndex ? "codec-combobox-option active" : "codec-combobox-option"}
          id={`${listboxId}-${index}`}
          key={`${option.label}-${option.value}`}
          onMouseDown={(event) => {
            event.preventDefault();
            selectOption(option);
          }}
          onMouseEnter={() => setActiveIndex(index)}
          role="option"
          tabIndex={-1}
        >
          {option.label}
        </div>
      ))}
    </div>
  ) : null;
  const portalTarget = getPortalTarget(inputRef.current);

  return (
    <div className="codec-combobox">
      <input
        aria-activedescendant={visible ? `${listboxId}-${clampedActiveIndex}` : undefined}
        aria-autocomplete="list"
        aria-controls={visible ? listboxId : undefined}
        aria-expanded={visible}
        aria-invalid={invalid || undefined}
        aria-label={ariaLabel || label}
        className={inputClassName}
        disabled={disabled}
        id={inputId}
        onBlur={() => {
          clearBlurTimeout();
          blurTimeoutRef.current = globalThis.setTimeout(() => {
            blurTimeoutRef.current = null;
            setOpen(false);
          }, 100);
        }}
        onChange={(event) => {
          onChange(event.currentTarget.value);
          setCursor(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
          setFiltering(true);
          setOpen(true);
          updateDropdownFrame();
        }}
        onClick={(event) => {
          clearBlurTimeout();
          const nextCursor = event.currentTarget.selectionStart ?? value.length;
          setCursor(nextCursor);
          setFiltering(false);
          setActiveIndex(getActiveSuggestionIndex(value, nextCursor, multiple, suggestionOptions));
          setOpen(true);
          updateDropdownFrame();
        }}
        onPointerCancel={() => {
          pointerDownRef.current = false;
        }}
        onPointerDown={() => {
          pointerDownRef.current = true;
        }}
        onPointerUp={() => {
          pointerDownRef.current = false;
        }}
        onFocus={(event) => {
          clearBlurTimeout();
          const nextCursor = event.currentTarget.selectionStart ?? value.length;
          setCursor(nextCursor);
          setFiltering(false);
          setActiveIndex(getActiveSuggestionIndex(value, nextCursor, multiple, suggestionOptions));
          if (!pointerDownRef.current) {
            setOpen(true);
            focusInputIntoView();
          }
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={(event) => setCursor(event.currentTarget.selectionStart ?? value.length)}
        onSelect={(event) => setCursor(event.currentTarget.selectionStart ?? value.length)}
        placeholder={placeholder}
        ref={inputRef}
        role="combobox"
        spellCheck={false}
        title={invalid ? validation.message : undefined}
        value={value}
      />
      <DropdownArrow disabled={disabled} />
      {portalTarget && dropdown ? createPortal(dropdown, portalTarget) : dropdown}
    </div>
  );
};

export { CodecCombobox };
